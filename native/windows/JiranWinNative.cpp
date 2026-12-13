// Native Windows 11 WinUI 3 Popup & System Integration plugin for Jiran.
//
// Provides:
// 1. True OS-composited Windows 11 Acrylic popups (DWMWA_SYSTEMBACKDROP_TYPE =
//    DWMSBT_TRANSIENTWINDOW, 8px OS-rounded corners, native DWM shadow,
//    Direct3D 11 + DXGI premultiplied-alpha SwapChain + DirectComposition +
//    Direct2D 1.1 + DirectWrite Segoe UI Variable Text).
// 2. Non-modal, WS_EX_NOACTIVATE presentation on Electron's UI thread so the
//    parent Mica window never flashes inactive gray and the JS event loop never
//    blocks. Results are posted back via PostMessageW(owner, WM_JIRAN_POPUP_RESULT).
// 3. Real Windows 11 8-step AccentPalette reader from HKCU registry and system
//    client-area animation query (SPI_GETCLIENTAREAANIMATION).

#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0A00
#endif
#ifndef WINVER
#define WINVER 0x0A00
#endif
#ifndef UNICODE
#define UNICODE
#endif
#ifndef _UNICODE
#define _UNICODE
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif

#include <windows.h>
#include <windowsx.h>
#include <dwmapi.h>
#include <d3d11.h>
#include <dxgi1_2.h>
#include <d2d1_1.h>
#include <dwrite.h>
#include <dcomp.h>

#ifndef WS_EX_NOREDIRECTIONBITMAP
#define WS_EX_NOREDIRECTIONBITMAP 0x00200000L
#endif

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <cwctype>
#include <memory>
#include <string>
#include <vector>

namespace {

constexpr UINT WM_JIRAN_POPUP_RESULT = WM_APP + 0x4A1;
constexpr UINT_PTR TIMER_ANIM = 1;
constexpr wchar_t kPopupClassName[] = L"JiranWin11NativePopupClass";

// Documented Windows 11 DWM attributes (dwmapi.h, Build 22000 / 22621+).
constexpr DWORD kDwmwaUseImmersiveDarkMode = 20;
constexpr DWORD kDwmwaWindowCornerPreference = 33;
constexpr DWORD kDwmwaBorderColor = 34;
constexpr DWORD kDwmwaSystemBackdropType = 38;
constexpr DWORD kDwmwcpRound = 2;
constexpr DWORD kDwmsbtNone = 1;
constexpr DWORD kDwmsbtTransientWindow = 3;

// WinUI 3 ComboBox / MenuFlyout geometry (in DIPs).
constexpr float kOuterPadX = 4.0f;
constexpr float kOuterPadY = 4.0f;
constexpr float kItemHeight = 32.0f;
constexpr float kItemGap = 2.0f;
constexpr float kRowPitch = kItemHeight + kItemGap;
constexpr float kItemRadius = 4.0f;
constexpr float kTextPadX = 12.0f;
constexpr float kPillWidth = 3.0f;
constexpr float kPillHeight = 16.0f;
constexpr float kPillRadius = 1.5f;
constexpr float kFontSize = 14.0f;
constexpr float kScrollThumbWidth = 3.0f;
constexpr float kScrollThumbMargin = 2.0f;
constexpr float kMaxDefaultHeight = 396.0f;
constexpr float kTriggerGap = 4.0f;

// WinUI 3 motion timings (ms).
constexpr double kOpenSlideMs = 190.0;
constexpr double kOpenAlphaMs = 115.0;
constexpr double kCloseMs = 85.0;
constexpr double kPillMoveMs = 210.0;
constexpr double kHoverFadeRate = 14.0; // ~70ms exponential blend

template <typename T>
class ComPtr {
 public:
  ComPtr() = default;
  ~ComPtr() { Reset(); }
  ComPtr(const ComPtr&) = delete;
  ComPtr& operator=(const ComPtr&) = delete;
  ComPtr(ComPtr&& other) noexcept : ptr_(other.ptr_) { other.ptr_ = nullptr; }
  ComPtr& operator=(ComPtr&& other) noexcept {
    if (this != &other) {
      Reset();
      ptr_ = other.ptr_;
      other.ptr_ = nullptr;
    }
    return *this;
  }

  T* Get() const { return ptr_; }
  T* operator->() const { return ptr_; }
  explicit operator bool() const { return ptr_ != nullptr; }
  T** ReleaseAndGetAddressOf() {
    Reset();
    return &ptr_;
  }
  void Reset(T* next = nullptr) {
    if (ptr_) ptr_->Release();
    ptr_ = next;
  }

 private:
  T* ptr_ = nullptr;
};

struct PopupItem {
  std::wstring label;
  bool disabled = false;
  bool danger = false;
  float hoverAlpha = 0.0f;
};

struct PopupRequest {
  uint32_t sessionId = 0;
  int anchorX = 0;
  int anchorY = 0;
  int anchorW = 0;
  int anchorH = 0;
  int minWidth = 140;
  int maxHeight = 396;
  int selected = -1;
  bool dark = true;
  bool solid = false;
  bool reducedMotion = false;
  uint32_t accentRgba = 0x60CDFFFFu;
  uint32_t accentTextRgba = 0x99EBFFFFu;
  std::vector<PopupItem> items;
};

// High-resolution monotonic clock in milliseconds.
double NowMs() {
  static double freqMs = []() {
    LARGE_INTEGER f{};
    QueryPerformanceFrequency(&f);
    return f.QuadPart > 0 ? (static_cast<double>(f.QuadPart) / 1000.0) : 1.0;
  }();
  LARGE_INTEGER now{};
  QueryPerformanceCounter(&now);
  return static_cast<double>(now.QuadPart) / freqMs;
}

// Accurate cubic-bezier easing solver (Newton-Raphson + bisection fallback).
float SolveCubicBezier(float x, float x1, float y1, float x2, float y2) {
  if (x <= 0.0f) return 0.0f;
  if (x >= 1.0f) return 1.0f;
  const float ax = 3.0f * x1 - 3.0f * x2 + 1.0f;
  const float bx = 3.0f * x2 - 6.0f * x1;
  const float cx = 3.0f * x1;
  const float ay = 3.0f * y1 - 3.0f * y2 + 1.0f;
  const float by = 3.0f * y2 - 6.0f * y1;
  const float cy = 3.0f * y1;

  auto sampleX = [&](float t) { return ((ax * t + bx) * t + cx) * t; };
  auto sampleDX = [&](float t) { return (3.0f * ax * t + 2.0f * bx) * t + cx; };
  auto sampleY = [&](float t) { return ((ay * t + by) * t + cy) * t; };

  float t = x;
  for (int i = 0; i < 6; ++i) {
    float err = sampleX(t) - x;
    if (std::fabs(err) < 1e-5f) return sampleY(t);
    float d = sampleDX(t);
    if (std::fabs(d) < 1e-6f) break;
    t -= err / d;
    if (t < 0.0f || t > 1.0f) break;
  }
  float lo = 0.0f, hi = 1.0f;
  t = x;
  for (int i = 0; i < 12; ++i) {
    float v = sampleX(t);
    if (std::fabs(v - x) < 1e-5f) break;
    if (v < x) lo = t;
    else hi = t;
    t = 0.5f * (lo + hi);
  }
  return sampleY(t);
}

// WinUI 3 Fluent exponential decelerate (0.05, 0.95, 0.15, 1.0).
float EaseWin11Enter(float t) {
  return SolveCubicBezier(t, 0.05f, 0.95f, 0.15f, 1.0f);
}

// WinUI 3 Fluent crisp exit (0.7, 0.0, 1.0, 0.5).
float EaseWin11Exit(float t) {
  return SolveCubicBezier(t, 0.7f, 0.0f, 1.0f, 0.5f);
}

// Subtle critically-damped WinUI 3 spring settle for selection pill.
float EaseWin11Spring(float t) {
  if (t <= 0.0f) return 0.0f;
  if (t >= 1.0f) return 1.0f;
  const float e = std::exp(-7.2f * t);
  const float raw = 1.0f - e * (std::cos(4.2f * t) + 0.45f * std::sin(4.2f * t));
  const float endVal = 1.0f - std::exp(-7.2f) * (std::cos(4.2f) + 0.45f * std::sin(4.2f));
  return raw / endVal;
}

D2D1_COLOR_F ColorFromRgba(uint32_t rgba, float alphaScale = 1.0f) {
  const float r = static_cast<float>((rgba >> 24) & 0xFFu) / 255.0f;
  const float g = static_cast<float>((rgba >> 16) & 0xFFu) / 255.0f;
  const float b = static_cast<float>((rgba >> 8) & 0xFFu) / 255.0f;
  const float a = (static_cast<float>(rgba & 0xFFu) / 255.0f) * alphaScale;
  return D2D1::ColorF(r, g, b, std::clamp(a, 0.0f, 1.0f));
}

std::wstring Utf8ToWide(const std::string& s) {
  if (s.empty()) return {};
  int needed = MultiByteToWideChar(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), nullptr, 0);
  if (needed <= 0) return {};
  std::wstring out(static_cast<size_t>(needed), L'\0');
  MultiByteToWideChar(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), out.data(), needed);
  return out;
}

// Minimal, strict, dependency-free UTF-8 JSON parser tailored for PopupRequest.
class JsonReader {
 public:
  explicit JsonReader(const char* src) : p_(src ? src : "") {}

  bool ParseRequest(PopupRequest& out) {
    SkipWs();
    if (!Consume('{')) return false;
    SkipWs();
    if (Peek() == '}') {
      ++p_;
      return !out.items.empty();
    }
    while (*p_) {
      std::string key;
      if (!ReadString(key)) return false;
      SkipWs();
      if (!Consume(':')) return false;
      SkipWs();
      if (key == "sessionId") {
        double v = 0;
        if (!ReadNumber(v)) return false;
        out.sessionId = static_cast<uint32_t>(std::max(0.0, v));
      } else if (key == "x") {
        double v = 0;
        if (!ReadNumber(v)) return false;
        out.anchorX = static_cast<int>(std::lround(v));
      } else if (key == "y") {
        double v = 0;
        if (!ReadNumber(v)) return false;
        out.anchorY = static_cast<int>(std::lround(v));
      } else if (key == "anchorWidth") {
        double v = 0;
        if (!ReadNumber(v)) return false;
        out.anchorW = static_cast<int>(std::lround(v));
      } else if (key == "anchorHeight") {
        double v = 0;
        if (!ReadNumber(v)) return false;
        out.anchorH = static_cast<int>(std::lround(v));
      } else if (key == "minWidth") {
        double v = 0;
        if (!ReadNumber(v)) return false;
        out.minWidth = static_cast<int>(std::lround(v));
      } else if (key == "maxHeight") {
        double v = 0;
        if (!ReadNumber(v)) return false;
        out.maxHeight = static_cast<int>(std::lround(v));
      } else if (key == "selected") {
        double v = -1;
        if (!ReadNumber(v)) return false;
        out.selected = static_cast<int>(std::lround(v));
      } else if (key == "dark") {
        if (!ReadBool(out.dark)) return false;
      } else if (key == "solid") {
        if (!ReadBool(out.solid)) return false;
      } else if (key == "reducedMotion") {
        if (!ReadBool(out.reducedMotion)) return false;
      } else if (key == "accentRgba") {
        double v = 0;
        if (!ReadNumber(v)) return false;
        out.accentRgba = static_cast<uint32_t>(v);
      } else if (key == "accentTextRgba") {
        double v = 0;
        if (!ReadNumber(v)) return false;
        out.accentTextRgba = static_cast<uint32_t>(v);
      } else if (key == "items") {
        if (!ReadItems(out.items)) return false;
      } else {
        if (!SkipValue()) return false;
      }
      SkipWs();
      if (Consume(',')) {
        SkipWs();
        continue;
      }
      if (Consume('}')) break;
      return false;
    }
    return !out.items.empty();
  }

 private:
  const char* p_;

  char Peek() const { return *p_; }
  void SkipWs() {
    while (*p_ == ' ' || *p_ == '\t' || *p_ == '\r' || *p_ == '\n') ++p_;
  }
  bool Consume(char c) {
    if (*p_ != c) return false;
    ++p_;
    return true;
  }

  static int HexDigit(char c) {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return 10 + (c - 'a');
    if (c >= 'A' && c <= 'F') return 10 + (c - 'A');
    return -1;
  }

  static void AppendUtf8(std::string& out, uint32_t cp) {
    if (cp <= 0x7Fu) {
      out.push_back(static_cast<char>(cp));
    } else if (cp <= 0x7FFu) {
      out.push_back(static_cast<char>(0xC0u | (cp >> 6)));
      out.push_back(static_cast<char>(0x80u | (cp & 0x3Fu)));
    } else if (cp <= 0xFFFFu) {
      out.push_back(static_cast<char>(0xE0u | (cp >> 12)));
      out.push_back(static_cast<char>(0x80u | ((cp >> 6) & 0x3Fu)));
      out.push_back(static_cast<char>(0x80u | (cp & 0x3Fu)));
    } else if (cp <= 0x10FFFFu) {
      out.push_back(static_cast<char>(0xF0u | (cp >> 18)));
      out.push_back(static_cast<char>(0x80u | ((cp >> 12) & 0x3Fu)));
      out.push_back(static_cast<char>(0x80u | ((cp >> 6) & 0x3Fu)));
      out.push_back(static_cast<char>(0x80u | (cp & 0x3Fu)));
    }
  }

  bool ReadHex4(uint32_t& val) {
    val = 0;
    for (int i = 0; i < 4; ++i) {
      int d = HexDigit(*p_);
      if (d < 0) return false;
      val = (val << 4) | static_cast<uint32_t>(d);
      ++p_;
    }
    return true;
  }

  bool ReadString(std::string& out) {
    if (!Consume('"')) return false;
    out.clear();
    while (*p_) {
      char c = *p_++;
      if (c == '"') return true;
      if (c == '\\') {
        char e = *p_++;
        if (!e) return false;
        switch (e) {
          case '"': out.push_back('"'); break;
          case '\\': out.push_back('\\'); break;
          case '/': out.push_back('/'); break;
          case 'b': out.push_back('\b'); break;
          case 'f': out.push_back('\f'); break;
          case 'n': out.push_back('\n'); break;
          case 'r': out.push_back('\r'); break;
          case 't': out.push_back('\t'); break;
          case 'u': {
            uint32_t cp = 0;
            if (!ReadHex4(cp)) return false;
            if (cp >= 0xD800u && cp <= 0xDBFFu && p_[0] == '\\' && p_[1] == 'u') {
              p_ += 2;
              uint32_t low = 0;
              if (!ReadHex4(low)) return false;
              if (low >= 0xDC00u && low <= 0xDFFFu) {
                cp = 0x10000u + (((cp - 0xD800u) << 10) | (low - 0xDC00u));
              }
            }
            AppendUtf8(out, cp);
            break;
          }
          default: return false;
        }
      } else {
        out.push_back(c);
      }
    }
    return false;
  }

  bool ReadNumber(double& out) {
    char* end = nullptr;
    out = std::strtod(p_, &end);
    if (end == p_) return false;
    p_ = end;
    return true;
  }

  bool ReadBool(bool& out) {
    if (std::strncmp(p_, "true", 4) == 0) {
      p_ += 4;
      out = true;
      return true;
    }
    if (std::strncmp(p_, "false", 5) == 0) {
      p_ += 5;
      out = false;
      return true;
    }
    return false;
  }

  bool ReadItems(std::vector<PopupItem>& items) {
    if (!Consume('[')) return false;
    SkipWs();
    if (Consume(']')) return true;
    while (*p_) {
      if (items.size() >= 512) return false;
      SkipWs();
      if (!Consume('{')) return false;
      PopupItem item;
      SkipWs();
      if (!Consume('}')) {
        while (*p_) {
          std::string key;
          if (!ReadString(key)) return false;
          SkipWs();
          if (!Consume(':')) return false;
          SkipWs();
          if (key == "label") {
            std::string utf8;
            if (!ReadString(utf8)) return false;
            item.label = Utf8ToWide(utf8);
          } else if (key == "disabled") {
            if (!ReadBool(item.disabled)) return false;
          } else if (key == "danger") {
            if (!ReadBool(item.danger)) return false;
          } else {
            if (!SkipValue()) return false;
          }
          SkipWs();
          if (Consume(',')) {
            SkipWs();
            continue;
          }
          if (Consume('}')) break;
          return false;
        }
      }
      items.push_back(std::move(item));
      SkipWs();
      if (Consume(',')) {
        SkipWs();
        continue;
      }
      if (Consume(']')) return true;
      return false;
    }
    return false;
  }

  bool SkipValue() {
    SkipWs();
    char c = Peek();
    if (c == '"') {
      std::string dummy;
      return ReadString(dummy);
    }
    if (c == '{') {
      ++p_;
      SkipWs();
      if (Consume('}')) return true;
      while (*p_) {
        std::string k;
        if (!ReadString(k)) return false;
        SkipWs();
        if (!Consume(':')) return false;
        if (!SkipValue()) return false;
        SkipWs();
        if (Consume(',')) {
          SkipWs();
          continue;
        }
        return Consume('}');
      }
      return false;
    }
    if (c == '[') {
      ++p_;
      SkipWs();
      if (Consume(']')) return true;
      while (*p_) {
        if (!SkipValue()) return false;
        SkipWs();
        if (Consume(',')) {
          SkipWs();
          continue;
        }
        return Consume(']');
      }
      return false;
    }
    if (std::strncmp(p_, "true", 4) == 0) {
      p_ += 4;
      return true;
    }
    if (std::strncmp(p_, "false", 5) == 0) {
      p_ += 5;
      return true;
    }
    if (std::strncmp(p_, "null", 4) == 0) {
      p_ += 4;
      return true;
    }
    double dummy = 0;
    return ReadNumber(dummy);
  }
};

uint32_t gLastStage = 0;
long gLastHr = 0;

// Shared Direct3D 11 / Direct2D 1.1 / DirectWrite / DirectComposition device.
struct GraphicsDevice {
  ComPtr<ID3D11Device> d3dDevice;
  ComPtr<IDXGIDevice> dxgiDevice;
  ComPtr<IDXGIFactory2> dxgiFactory;
  ComPtr<ID2D1Factory1> d2dFactory;
  ComPtr<ID2D1Device> d2dDevice;
  ComPtr<IDWriteFactory> dwriteFactory;
  ComPtr<IDCompositionDevice> dcompDevice;
  std::wstring uiFontFamily = L"Segoe UI";

  void Reset() {
    dcompDevice.Reset();
    dwriteFactory.Reset();
    d2dDevice.Reset();
    d2dFactory.Reset();
    dxgiFactory.Reset();
    dxgiDevice.Reset();
    d3dDevice.Reset();
  }

  bool EnsureInitialized() {
    if (d3dDevice && d2dDevice && dwriteFactory && dcompDevice && dxgiFactory) {
      return true;
    }
    Reset();

    UINT flags = D3D11_CREATE_DEVICE_BGRA_SUPPORT;
    const D3D_FEATURE_LEVEL levels[] = {
      D3D_FEATURE_LEVEL_11_1,
      D3D_FEATURE_LEVEL_11_0,
      D3D_FEATURE_LEVEL_10_1,
      D3D_FEATURE_LEVEL_10_0
    };
    HRESULT hr = D3D11CreateDevice(
      nullptr, D3D_DRIVER_TYPE_HARDWARE, nullptr, flags,
      levels, static_cast<UINT>(sizeof(levels) / sizeof(levels[0])),
      D3D11_SDK_VERSION, d3dDevice.ReleaseAndGetAddressOf(), nullptr, nullptr
    );
    if (FAILED(hr)) {
      hr = D3D11CreateDevice(
        nullptr, D3D_DRIVER_TYPE_WARP, nullptr, flags,
        levels, static_cast<UINT>(sizeof(levels) / sizeof(levels[0])),
        D3D11_SDK_VERSION, d3dDevice.ReleaseAndGetAddressOf(), nullptr, nullptr
      );
    }
    if (FAILED(hr)) { gLastStage = 10; gLastHr = hr; return false; }

    hr = d3dDevice->QueryInterface(__uuidof(IDXGIDevice), reinterpret_cast<void**>(dxgiDevice.ReleaseAndGetAddressOf()));
    if (FAILED(hr)) { gLastStage = 11; gLastHr = hr; Reset(); return false; }

    ComPtr<IDXGIAdapter> adapter;
    hr = dxgiDevice->GetAdapter(adapter.ReleaseAndGetAddressOf());
    if (FAILED(hr)) { gLastStage = 12; gLastHr = hr; Reset(); return false; }
    hr = adapter->GetParent(__uuidof(IDXGIFactory2), reinterpret_cast<void**>(dxgiFactory.ReleaseAndGetAddressOf()));
    if (FAILED(hr)) { gLastStage = 13; gLastHr = hr; Reset(); return false; }

    D2D1_FACTORY_OPTIONS d2dOpts{};
    hr = D2D1CreateFactory(
      D2D1_FACTORY_TYPE_SINGLE_THREADED,
      __uuidof(ID2D1Factory1),
      &d2dOpts,
      reinterpret_cast<void**>(d2dFactory.ReleaseAndGetAddressOf())
    );
    if (FAILED(hr)) { gLastStage = 14; gLastHr = hr; Reset(); return false; }

    hr = d2dFactory->CreateDevice(dxgiDevice.Get(), d2dDevice.ReleaseAndGetAddressOf());
    if (FAILED(hr)) { gLastStage = 15; gLastHr = hr; Reset(); return false; }

    hr = DWriteCreateFactory(
      DWRITE_FACTORY_TYPE_SHARED,
      __uuidof(IDWriteFactory),
      reinterpret_cast<IUnknown**>(dwriteFactory.ReleaseAndGetAddressOf())
    );
    if (FAILED(hr)) { gLastStage = 16; gLastHr = hr; Reset(); return false; }

    hr = DCompositionCreateDevice(
      dxgiDevice.Get(),
      __uuidof(IDCompositionDevice),
      reinterpret_cast<void**>(dcompDevice.ReleaseAndGetAddressOf())
    );
    if (FAILED(hr)) { gLastStage = 17; gLastHr = hr; Reset(); return false; }

    // Prefer Windows 11's native Segoe UI Variable Text when installed.
    ComPtr<IDWriteFontCollection> sysFonts;
    if (SUCCEEDED(dwriteFactory->GetSystemFontCollection(sysFonts.ReleaseAndGetAddressOf(), FALSE))) {
      UINT32 idx = 0;
      BOOL exists = FALSE;
      if (SUCCEEDED(sysFonts->FindFamilyName(L"Segoe UI Variable Text", &idx, &exists)) && exists) {
        uiFontFamily = L"Segoe UI Variable Text";
      } else {
        uiFontFamily = L"Segoe UI";
      }
    }

    return true;
  }
};

GraphicsDevice gGraphics;

class NativePopupWindow;
NativePopupWindow* gActivePopup = nullptr;
HHOOK gMouseHook = nullptr;
HHOOK gKeyboardHook = nullptr;

class NativePopupWindow {
 public:
  NativePopupWindow(HWND owner, PopupRequest&& req)
    : owner_(owner), req_(std::move(req)) {}

  ~NativePopupWindow() {
    UninstallHooks();
    if (hwnd_) {
      KillTimer(hwnd_, TIMER_ANIM);
      SetWindowLongPtrW(hwnd_, GWLP_USERDATA, 0);
      DestroyWindow(hwnd_);
      hwnd_ = nullptr;
    }
    if (gActivePopup == this) gActivePopup = nullptr;
  }

  HWND Hwnd() const { return hwnd_; }
  bool IsClosing() const { return closing_; }

  bool Open() {
    if (!gGraphics.EnsureInitialized()) return false;
    if (!EnsureWindowClass()) return false;

    dpi_ = QueryOwnerDpi(owner_);
    scale_ = static_cast<float>(dpi_) / 96.0f;

    // Create DirectWrite text format & ellipsis trimming sign.
    HRESULT hr = gGraphics.dwriteFactory->CreateTextFormat(
      gGraphics.uiFontFamily.c_str(),
      nullptr,
      DWRITE_FONT_WEIGHT_REGULAR,
      DWRITE_FONT_STYLE_NORMAL,
      DWRITE_FONT_STRETCH_NORMAL,
      kFontSize,
      L"",
      textFormat_.ReleaseAndGetAddressOf()
    );
    if (FAILED(hr)) return false;
    textFormat_->SetParagraphAlignment(DWRITE_PARAGRAPH_ALIGNMENT_CENTER);
    textFormat_->SetTextAlignment(DWRITE_TEXT_ALIGNMENT_LEADING);
    textFormat_->SetWordWrapping(DWRITE_WORD_WRAPPING_NO_WRAP);
    ComPtr<IDWriteInlineObject> ellipsis;
    if (SUCCEEDED(gGraphics.dwriteFactory->CreateEllipsisTrimmingSign(textFormat_.Get(), ellipsis.ReleaseAndGetAddressOf()))) {
      DWRITE_TRIMMING trimming{DWRITE_TRIMMING_GRANULARITY_CHARACTER, 0, 0};
      textFormat_->SetTrimming(&trimming, ellipsis.Get());
    }

    ComputeLayoutAndPosition();

    hwnd_ = CreateWindowExW(
      WS_EX_TOOLWINDOW | WS_EX_TOPMOST | WS_EX_NOACTIVATE | WS_EX_NOREDIRECTIONBITMAP,
      kPopupClassName,
      L"",
      WS_POPUP | WS_CLIPCHILDREN | WS_CLIPSIBLINGS,
      winRect_.left,
      winRect_.top,
      winRect_.right - winRect_.left,
      winRect_.bottom - winRect_.top,
      owner_,
      nullptr,
      GetModuleHandleW(nullptr),
      this
    );
    if (!hwnd_) return false;

    ApplyDwmAttributes();
    if (!CreateCompositionSurface()) {
      DestroyWindow(hwnd_);
      hwnd_ = nullptr;
      return false;
    }

    // Initialize selection & scroll state.
    activeIndex_ = req_.selected;
    if (activeIndex_ >= 0 && activeIndex_ < static_cast<int>(req_.items.size())) {
      pillY_ = ItemTopDip(activeIndex_) + (kItemHeight - kPillHeight) * 0.5f;
      pillFromY_ = pillY_;
      pillToY_ = pillY_;
      EnsureItemVisible(activeIndex_);
    }

    openStartMs_ = NowMs();
    lastTickMs_ = openStartMs_;
    lastKeySearchMs_ = 0.0;

    RenderFrame();
    ShowWindow(hwnd_, SW_SHOWNOACTIVATE);
    InstallHooks();
    SetTimer(hwnd_, TIMER_ANIM, 8, nullptr);
    return true;
  }

  void BeginClose(int resultIndex, bool notifyOwner) {
    if (closing_) return;
    closing_ = true;
    UninstallHooks();

    if (notifyOwner && !notified_ && owner_ && IsWindow(owner_)) {
      notified_ = true;
      PostMessageW(owner_, WM_JIRAN_POPUP_RESULT, static_cast<WPARAM>(req_.sessionId), static_cast<LPARAM>(resultIndex));
    }

    if (req_.reducedMotion || !hwnd_) {
      FinishDestroy();
      return;
    }
    closeStartMs_ = NowMs();
    SetTimer(hwnd_, TIMER_ANIM, 8, nullptr);
  }

  void CloseImmediately() {
    UninstallHooks();
    if (!notified_ && owner_ && IsWindow(owner_)) {
      notified_ = true;
      PostMessageW(owner_, WM_JIRAN_POPUP_RESULT, static_cast<WPARAM>(req_.sessionId), static_cast<LPARAM>(-1));
    }
    FinishDestroy();
  }

  // Called from thread-local WH_MOUSE hook to light-dismiss on outside clicks.
  bool HandleGlobalMouseMessage(WPARAM wParam, const POINT& pt) {
    if (closing_ || !hwnd_) return false;
    if (wParam == WM_LBUTTONDOWN || wParam == WM_RBUTTONDOWN || wParam == WM_MBUTTONDOWN ||
        wParam == WM_NCLBUTTONDOWN || wParam == WM_NCRBUTTONDOWN) {
      RECT rc{};
      GetWindowRect(hwnd_, &rc);
      if (!PtInRect(&rc, pt)) {
        // Clicking the original trigger closes without immediately reopening.
        const bool onTrigger = PtInRect(&anchorScreenRect_, pt) != FALSE;
        BeginClose(-1, true);
        return onTrigger;
      }
    }
    return false;
  }

  // Called from thread-local WH_KEYBOARD hook while popup is open (non-activating).
  bool HandleGlobalKeyDown(WPARAM vk) {
    if (closing_ || !hwnd_) return false;
    switch (vk) {
      case VK_ESCAPE:
      case VK_TAB:
        BeginClose(-1, true);
        return true;
      case VK_UP:
        MoveActive(-1);
        return true;
      case VK_DOWN:
        MoveActive(1);
        return true;
      case VK_HOME:
        JumpToEdge(true);
        return true;
      case VK_END:
        JumpToEdge(false);
        return true;
      case VK_PRIOR:
        MoveActive(-6);
        return true;
      case VK_NEXT:
        MoveActive(6);
        return true;
      case VK_RETURN:
      case VK_SPACE: {
        int pick = (activeIndex_ >= 0 && activeIndex_ < static_cast<int>(req_.items.size()) && !req_.items[activeIndex_].disabled)
          ? activeIndex_
          : req_.selected;
        if (pick >= 0 && pick < static_cast<int>(req_.items.size()) && !req_.items[pick].disabled) {
          CommitSelection(pick);
        } else {
          BeginClose(-1, true);
        }
        return true;
      }
      default: {
        // Basic ASCII type-ahead search for alphanumeric keys.
        if ((vk >= 'A' && vk <= 'Z') || (vk >= '0' && vk <= '9')) {
          HandleTypeAhead(static_cast<wchar_t>(towlower(static_cast<wint_t>(vk))));
          return true;
        }
        return false;
      }
    }
  }

  static LRESULT CALLBACK WindowProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam) {
    NativePopupWindow* self = nullptr;
    if (msg == WM_NCCREATE) {
      auto* cs = reinterpret_cast<CREATESTRUCTW*>(lParam);
      self = static_cast<NativePopupWindow*>(cs->lpCreateParams);
      SetWindowLongPtrW(hwnd, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(self));
      self->hwnd_ = hwnd;
    } else {
      self = reinterpret_cast<NativePopupWindow*>(GetWindowLongPtrW(hwnd, GWLP_USERDATA));
    }
    if (!self) return DefWindowProcW(hwnd, msg, wParam, lParam);
    return self->OnMessage(msg, wParam, lParam);
  }

 private:
  HWND owner_ = nullptr;
  HWND hwnd_ = nullptr;
  PopupRequest req_;

  UINT dpi_ = 96;
  float scale_ = 1.0f;
  RECT anchorScreenRect_{};
  RECT winRect_{};
  float widthDip_ = 160.0f;
  float heightDip_ = 40.0f;
  float contentHeightDip_ = 40.0f;
  float maxScrollDip_ = 0.0f;
  float scrollDip_ = 0.0f;
  float targetScrollDip_ = 0.0f;
  bool flippedUp_ = false;

  int hoverIndex_ = -1;
  int pressedIndex_ = -1;
  int activeIndex_ = -1;
  bool keyboardMode_ = false;
  bool trackingMouseLeave_ = false;

  // Motion state
  double openStartMs_ = 0.0;
  double closeStartMs_ = 0.0;
  double lastTickMs_ = 0.0;
  bool closing_ = false;
  bool notified_ = false;

  // Selection pill Connected-Pipe animation state
  float pillY_ = 0.0f;
  float pillFromY_ = 0.0f;
  float pillToY_ = 0.0f;
  double pillAnimStartMs_ = -1000.0;

  // Type-ahead buffer
  std::wstring searchPrefix_;
  double lastKeySearchMs_ = 0.0;

  // DirectComposition / Direct2D resources
  ComPtr<IDXGISwapChain1> swapChain_;
  ComPtr<ID2D1DeviceContext> d2dCtx_;
  ComPtr<ID2D1Bitmap1> targetBitmap_;
  ComPtr<IDCompositionTarget> dcompTarget_;
  ComPtr<IDCompositionVisual> dcompVisual_;
  ComPtr<IDWriteTextFormat> textFormat_;

  static bool EnsureWindowClass() {
    static bool registered = false;
    if (registered) return true;
    WNDCLASSEXW wc{};
    wc.cbSize = sizeof(wc);
    wc.style = CS_HREDRAW | CS_VREDRAW;
    wc.lpfnWndProc = WindowProc;
    wc.hInstance = GetModuleHandleW(nullptr);
    wc.hCursor = LoadCursorW(nullptr, IDC_ARROW);
    wc.lpszClassName = kPopupClassName;
    if (RegisterClassExW(&wc) || GetLastError() == ERROR_CLASS_ALREADY_EXISTS) {
      registered = true;
      return true;
    }
    return false;
  }

  static UINT QueryOwnerDpi(HWND owner) {
    HMODULE user32 = GetModuleHandleW(L"user32.dll");
    if (user32) {
      using GetDpiForWindowFn = UINT(WINAPI*)(HWND);
      auto fn = reinterpret_cast<GetDpiForWindowFn>(GetProcAddress(user32, "GetDpiForWindow"));
      if (fn && owner) {
        UINT d = fn(owner);
        if (d >= 96) return d;
      }
    }
    HDC dc = GetDC(owner);
    UINT d = dc ? static_cast<UINT>(GetDeviceCaps(dc, LOGPIXELSX)) : 96u;
    if (dc) ReleaseDC(owner, dc);
    return d >= 96 ? d : 96u;
  }

  float ItemTopDip(int index) const {
    return kOuterPadY + static_cast<float>(index) * kRowPitch;
  }

  float MeasureLongestItemDip() const {
    float maxW = 0.0f;
    for (const auto& item : req_.items) {
      ComPtr<IDWriteTextLayout> layout;
      if (SUCCEEDED(gGraphics.dwriteFactory->CreateTextLayout(
            item.label.c_str(),
            static_cast<UINT32>(item.label.size()),
            textFormat_.Get(),
            1000.0f,
            kItemHeight,
            layout.ReleaseAndGetAddressOf()))) {
        DWRITE_TEXT_METRICS m{};
        if (SUCCEEDED(layout->GetMetrics(&m))) {
          maxW = std::max(maxW, m.widthIncludingTrailingWhitespace);
        }
      }
    }
    return std::ceil(maxW) + kOuterPadX * 2.0f + kTextPadX * 2.0f + 12.0f;
  }

  void ComputeLayoutAndPosition() {
    POINT originClient{0, 0};
    ClientToScreen(owner_, &originClient);

    anchorScreenRect_.left = originClient.x + static_cast<int>(std::lround(req_.anchorX * scale_));
    anchorScreenRect_.top = originClient.y + static_cast<int>(std::lround(req_.anchorY * scale_));
    anchorScreenRect_.right = anchorScreenRect_.left + static_cast<int>(std::lround(req_.anchorW * scale_));
    anchorScreenRect_.bottom = anchorScreenRect_.top + static_cast<int>(std::lround(req_.anchorH * scale_));

    HMONITOR mon = MonitorFromRect(&anchorScreenRect_, MONITOR_DEFAULTTONEAREST);
    MONITORINFO mi{};
    mi.cbSize = sizeof(mi);
    if (!GetMonitorInfoW(mon, &mi)) {
      mi.rcWork = {0, 0, GetSystemMetrics(SM_CXSCREEN), GetSystemMetrics(SM_CYSCREEN)};
    }
    const RECT work = mi.rcWork;
    const float workWDip = static_cast<float>(work.right - work.left) / scale_;
    const float workHDip = static_cast<float>(work.bottom - work.top) / scale_;

    const float measuredW = MeasureLongestItemDip();
    const float desiredMinW = std::max(static_cast<float>(req_.minWidth), static_cast<float>(req_.anchorW));
    widthDip_ = std::clamp(std::max(desiredMinW, measuredW), 140.0f, std::min(440.0f, workWDip - 16.0f));

    const int n = static_cast<int>(req_.items.size());
    contentHeightDip_ = kOuterPadY * 2.0f + static_cast<float>(n) * kItemHeight + static_cast<float>(std::max(0, n - 1)) * kItemGap;
    const float capH = std::min(static_cast<float>(req_.maxHeight > 0 ? req_.maxHeight : kMaxDefaultHeight), workHDip - 16.0f);
    heightDip_ = std::min(contentHeightDip_, std::max(kItemHeight + kOuterPadY * 2.0f, capH));
    maxScrollDip_ = std::max(0.0f, contentHeightDip_ - heightDip_);

    const int pxW = std::max(1, static_cast<int>(std::lround(widthDip_ * scale_)));
    const int pxH = std::max(1, static_cast<int>(std::lround(heightDip_ * scale_)));
    const int gapPx = static_cast<int>(std::lround(kTriggerGap * scale_));

    int left = anchorScreenRect_.left;
    if (left + pxW > work.right - 8) left = work.right - 8 - pxW;
    if (left < work.left + 8) left = work.left + 8;

    const int spaceBelow = work.bottom - 8 - (anchorScreenRect_.bottom + gapPx);
    const int spaceAbove = (anchorScreenRect_.top - gapPx) - (work.top + 8);
    int top = anchorScreenRect_.bottom + gapPx;
    flippedUp_ = false;
    if (spaceBelow < pxH && spaceAbove > spaceBelow) {
      flippedUp_ = true;
      top = anchorScreenRect_.top - gapPx - pxH;
    }
    if (top + pxH > work.bottom - 8) top = work.bottom - 8 - pxH;
    if (top < work.top + 8) top = work.top + 8;

    winRect_ = {left, top, left + pxW, top + pxH};
  }

  void ApplyDwmAttributes() {
    const BOOL darkMode = req_.dark ? TRUE : FALSE;
    DwmSetWindowAttribute(hwnd_, kDwmwaUseImmersiveDarkMode, &darkMode, sizeof(darkMode));

    const DWORD corner = kDwmwcpRound;
    DwmSetWindowAttribute(hwnd_, kDwmwaWindowCornerPreference, &corner, sizeof(corner));

    // WinUI 3 SurfaceStrokeColorFlyout border (never turns accent-colored).
    const COLORREF borderColor = req_.dark ? RGB(0x45, 0x45, 0x45) : RGB(0xE0, 0xE0, 0xE0);
    DwmSetWindowAttribute(hwnd_, kDwmwaBorderColor, &borderColor, sizeof(borderColor));

    const DWORD backdrop = req_.solid ? kDwmsbtNone : kDwmsbtTransientWindow;
    DwmSetWindowAttribute(hwnd_, kDwmwaSystemBackdropType, &backdrop, sizeof(backdrop));

    const MARGINS margins{-1, -1, -1, -1};
    DwmExtendFrameIntoClientArea(hwnd_, &margins);
  }

  bool CreateCompositionSurface() {
    const UINT pxW = static_cast<UINT>(std::max<LONG>(1, winRect_.right - winRect_.left));
    const UINT pxH = static_cast<UINT>(std::max<LONG>(1, winRect_.bottom - winRect_.top));

    DXGI_SWAP_CHAIN_DESC1 desc{};
    desc.Width = pxW;
    desc.Height = pxH;
    desc.Format = DXGI_FORMAT_B8G8R8A8_UNORM;
    desc.SampleDesc.Count = 1;
    desc.BufferUsage = DXGI_USAGE_RENDER_TARGET_OUTPUT;
    desc.BufferCount = 2;
    desc.Scaling = DXGI_SCALING_STRETCH;
    desc.SwapEffect = DXGI_SWAP_EFFECT_FLIP_SEQUENTIAL;
    desc.AlphaMode = DXGI_ALPHA_MODE_PREMULTIPLIED;

    HRESULT hr = gGraphics.dxgiFactory->CreateSwapChainForComposition(
      gGraphics.dxgiDevice.Get(), &desc, nullptr, swapChain_.ReleaseAndGetAddressOf()
    );
    if (FAILED(hr)) { gLastStage = 30; gLastHr = hr; return false; }

    hr = gGraphics.d2dDevice->CreateDeviceContext(D2D1_DEVICE_CONTEXT_OPTIONS_NONE, d2dCtx_.ReleaseAndGetAddressOf());
    if (FAILED(hr)) { gLastStage = 31; gLastHr = hr; return false; }
    d2dCtx_->SetDpi(static_cast<float>(dpi_), static_cast<float>(dpi_));
    d2dCtx_->SetTextAntialiasMode(D2D1_TEXT_ANTIALIAS_MODE_GRAYSCALE);

    ComPtr<IDXGISurface> surface;
    hr = swapChain_->GetBuffer(0, __uuidof(IDXGISurface), reinterpret_cast<void**>(surface.ReleaseAndGetAddressOf()));
    if (FAILED(hr)) { gLastStage = 32; gLastHr = hr; return false; }

    D2D1_BITMAP_PROPERTIES1 bp = D2D1::BitmapProperties1(
      D2D1_BITMAP_OPTIONS_TARGET | D2D1_BITMAP_OPTIONS_CANNOT_DRAW,
      D2D1::PixelFormat(DXGI_FORMAT_B8G8R8A8_UNORM, D2D1_ALPHA_MODE_PREMULTIPLIED),
      static_cast<float>(dpi_),
      static_cast<float>(dpi_)
    );
    hr = d2dCtx_->CreateBitmapFromDxgiSurface(surface.Get(), &bp, targetBitmap_.ReleaseAndGetAddressOf());
    if (FAILED(hr)) { gLastStage = 33; gLastHr = hr; return false; }
    d2dCtx_->SetTarget(targetBitmap_.Get());

    hr = gGraphics.dcompDevice->CreateTargetForHwnd(hwnd_, TRUE, dcompTarget_.ReleaseAndGetAddressOf());
    if (FAILED(hr)) { gLastStage = 34; gLastHr = hr; return false; }
    hr = gGraphics.dcompDevice->CreateVisual(dcompVisual_.ReleaseAndGetAddressOf());
    if (FAILED(hr)) { gLastStage = 35; gLastHr = hr; return false; }
    hr = dcompVisual_->SetContent(swapChain_.Get());
    if (FAILED(hr)) { gLastStage = 36; gLastHr = hr; return false; }
    hr = dcompTarget_->SetRoot(dcompVisual_.Get());
    if (FAILED(hr)) { gLastStage = 37; gLastHr = hr; return false; }
    hr = gGraphics.dcompDevice->Commit();
    if (FAILED(hr)) { gLastStage = 38; gLastHr = hr; return false; }
    return true;
  }

  void InstallHooks() {
    const DWORD tid = GetCurrentThreadId();
    if (!gMouseHook) {
      gMouseHook = SetWindowsHookExW(WH_MOUSE, MouseHookProc, nullptr, tid);
    }
    if (!gKeyboardHook) {
      gKeyboardHook = SetWindowsHookExW(WH_KEYBOARD, KeyboardHookProc, nullptr, tid);
    }
  }

  static void UninstallHooks() {
    if (gMouseHook) {
      UnhookWindowsHookEx(gMouseHook);
      gMouseHook = nullptr;
    }
    if (gKeyboardHook) {
      UnhookWindowsHookEx(gKeyboardHook);
      gKeyboardHook = nullptr;
    }
  }

  static LRESULT CALLBACK MouseHookProc(int nCode, WPARAM wParam, LPARAM lParam) {
    if (nCode >= 0 && gActivePopup && lParam) {
      auto* info = reinterpret_cast<MOUSEHOOKSTRUCT*>(lParam);
      if (gActivePopup->HandleGlobalMouseMessage(wParam, info->pt)) {
        return 1; // Swallow trigger re-click so dropdown toggles closed cleanly.
      }
    }
    return CallNextHookEx(gMouseHook, nCode, wParam, lParam);
  }

  static LRESULT CALLBACK KeyboardHookProc(int nCode, WPARAM wParam, LPARAM lParam) {
    if (nCode == HC_ACTION && gActivePopup) {
      const bool isKeyUp = (lParam & (1L << 31)) != 0;
      if (!isKeyUp && gActivePopup->HandleGlobalKeyDown(wParam)) {
        return 1;
      }
      if (isKeyUp && (wParam == VK_ESCAPE || wParam == VK_RETURN || wParam == VK_SPACE ||
          wParam == VK_UP || wParam == VK_DOWN || wParam == VK_HOME || wParam == VK_END)) {
        return 1;
      }
    }
    return CallNextHookEx(gKeyboardHook, nCode, wParam, lParam);
  }

  int HitTestItem(float yDip) const {
    const float localY = yDip + scrollDip_ - kOuterPadY;
    if (localY < 0.0f) return -1;
    const int idx = static_cast<int>(localY / kRowPitch);
    if (idx < 0 || idx >= static_cast<int>(req_.items.size())) return -1;
    const float withinRow = localY - static_cast<float>(idx) * kRowPitch;
    if (withinRow > kItemHeight) return -1;
    return idx;
  }

  void EnsureItemVisible(int index) {
    if (index < 0 || index >= static_cast<int>(req_.items.size())) return;
    const float top = ItemTopDip(index) - kOuterPadY;
    const float bottom = top + kItemHeight + kOuterPadY * 2.0f;
    if (top < targetScrollDip_) {
      targetScrollDip_ = std::max(0.0f, top);
    } else if (bottom > targetScrollDip_ + heightDip_) {
      targetScrollDip_ = std::min(maxScrollDip_, bottom - heightDip_);
    }
    if (req_.reducedMotion) scrollDip_ = targetScrollDip_;
  }

  void MoveActive(int delta) {
    const int n = static_cast<int>(req_.items.size());
    if (n == 0) return;
    keyboardMode_ = true;
    int start = activeIndex_;
    if (start < 0 || start >= n) start = delta > 0 ? -1 : n;
    int step = delta > 0 ? 1 : -1;
    int remaining = std::abs(delta);
    int candidate = start;
    for (int guard = 0; guard < n * 2 && remaining > 0; ++guard) {
      int next = candidate + step;
      if (next < 0) next = (std::abs(delta) == 1) ? n - 1 : 0;
      if (next >= n) next = (std::abs(delta) == 1) ? 0 : n - 1;
      candidate = next;
      if (!req_.items[candidate].disabled) {
        --remaining;
      }
      if (std::abs(delta) > 1 && (candidate == 0 || candidate == n - 1)) break;
    }
    if (candidate >= 0 && candidate < n && !req_.items[candidate].disabled) {
      activeIndex_ = candidate;
      hoverIndex_ = candidate;
      EnsureItemVisible(candidate);
      RenderFrame();
    }
  }

  void JumpToEdge(bool toStart) {
    const int n = static_cast<int>(req_.items.size());
    keyboardMode_ = true;
    for (int i = 0; i < n; ++i) {
      int idx = toStart ? i : (n - 1 - i);
      if (!req_.items[idx].disabled) {
        activeIndex_ = idx;
        hoverIndex_ = idx;
        EnsureItemVisible(idx);
        RenderFrame();
        return;
      }
    }
  }

  void HandleTypeAhead(wchar_t ch) {
    const double now = NowMs();
    if (now - lastKeySearchMs_ > 550.0) searchPrefix_.clear();
    lastKeySearchMs_ = now;
    searchPrefix_.push_back(ch);
    const int n = static_cast<int>(req_.items.size());
    auto matches = [&](int idx, const std::wstring& prefix) {
      if (req_.items[idx].disabled) return false;
      const auto& s = req_.items[idx].label;
      if (s.size() < prefix.size()) return false;
      for (size_t i = 0; i < prefix.size(); ++i) {
        if (towlower(static_cast<wint_t>(s[i])) != prefix[i]) return false;
      }
      return true;
    };
    const int start = (activeIndex_ >= 0) ? activeIndex_ : 0;
    for (int offset = 0; offset < n; ++offset) {
      int idx = (start + offset) % n;
      if (matches(idx, searchPrefix_)) {
        keyboardMode_ = true;
        activeIndex_ = idx;
        hoverIndex_ = idx;
        EnsureItemVisible(idx);
        RenderFrame();
        return;
      }
    }
    // Single-letter repeat cycles through items starting with that letter.
    if (searchPrefix_.size() > 1) {
      std::wstring single(1, ch);
      for (int offset = 1; offset <= n; ++offset) {
        int idx = (start + offset) % n;
        if (matches(idx, single)) {
          keyboardMode_ = true;
          activeIndex_ = idx;
          hoverIndex_ = idx;
          EnsureItemVisible(idx);
          RenderFrame();
          return;
        }
      }
    }
  }

  void CommitSelection(int index) {
    if (index < 0 || index >= static_cast<int>(req_.items.size()) || req_.items[index].disabled) return;
    if (req_.selected >= 0 && index != req_.selected) {
      pillFromY_ = pillY_;
      pillToY_ = ItemTopDip(index) + (kItemHeight - kPillHeight) * 0.5f;
      pillAnimStartMs_ = NowMs();
      req_.selected = index;
    }
    BeginClose(index, true);
  }

  void FinishDestroy() {
    HWND h = hwnd_;
    hwnd_ = nullptr;
    if (h) {
      KillTimer(h, TIMER_ANIM);
      SetWindowLongPtrW(h, GWLP_USERDATA, 0);
      DestroyWindow(h);
    }
    if (gActivePopup == this) gActivePopup = nullptr;
    delete this;
  }

  bool StepAnimations(double nowMs) {
    const double dtSec = std::clamp((nowMs - lastTickMs_) / 1000.0, 0.0, 0.05);
    lastTickMs_ = nowMs;
    bool needsMore = false;

    if (closing_) {
      const double elapsed = nowMs - closeStartMs_;
      if (elapsed >= kCloseMs || req_.reducedMotion) {
        FinishDestroy();
        return false;
      }
      needsMore = true;
    } else if (!req_.reducedMotion && (nowMs - openStartMs_) < kOpenSlideMs) {
      needsMore = true;
    }

    // Smooth scroll interpolation.
    if (std::fabs(targetScrollDip_ - scrollDip_) > 0.25f) {
      const float alpha = 1.0f - std::exp(static_cast<float>(-18.0 * dtSec));
      scrollDip_ += (targetScrollDip_ - scrollDip_) * alpha;
      needsMore = true;
    } else {
      scrollDip_ = targetScrollDip_;
    }

    // Smooth per-row hover fade.
    for (int i = 0; i < static_cast<int>(req_.items.size()); ++i) {
      const float target = (i == hoverIndex_ && !req_.items[i].disabled) ? 1.0f : 0.0f;
      float& cur = req_.items[i].hoverAlpha;
      if (req_.reducedMotion) {
        cur = target;
      } else if (std::fabs(target - cur) > 0.01f) {
        const float factor = 1.0f - std::exp(static_cast<float>(-kHoverFadeRate * dtSec));
        cur += (target - cur) * factor;
        needsMore = true;
      } else {
        cur = target;
      }
    }

    // Smooth selection pill glide.
    if (req_.selected >= 0) {
      const double pillElapsed = nowMs - pillAnimStartMs_;
      if (!req_.reducedMotion && pillElapsed >= 0.0 && pillElapsed < kPillMoveMs) {
        const float p = EaseWin11Spring(static_cast<float>(pillElapsed / kPillMoveMs));
        pillY_ = pillFromY_ + (pillToY_ - pillFromY_) * p;
        needsMore = true;
      } else {
        pillY_ = pillToY_;
      }
    }

    return needsMore;
  }

  void RenderFrame() {
    if (!d2dCtx_ || !swapChain_ || !hwnd_) return;
    const double nowMs = NowMs();

    float contentAlpha = 1.0f;
    float slideOffsetY = 0.0f;
    float clipFraction = 1.0f;

    if (closing_) {
      const float t = req_.reducedMotion ? 1.0f : std::clamp(static_cast<float>((nowMs - closeStartMs_) / kCloseMs), 0.0f, 1.0f);
      const float eased = EaseWin11Exit(t);
      contentAlpha = 1.0f - eased;
      slideOffsetY = (flippedUp_ ? 6.0f : -6.0f) * eased;
    } else if (!req_.reducedMotion) {
      const float tSlide = std::clamp(static_cast<float>((nowMs - openStartMs_) / kOpenSlideMs), 0.0f, 1.0f);
      const float tAlpha = std::clamp(static_cast<float>((nowMs - openStartMs_) / kOpenAlphaMs), 0.0f, 1.0f);
      const float easedSlide = EaseWin11Enter(tSlide);
      contentAlpha = EaseWin11Enter(tAlpha);
      slideOffsetY = (flippedUp_ ? 12.0f : -12.0f) * (1.0f - easedSlide);
      clipFraction = 0.72f + 0.28f * easedSlide;
    }

    d2dCtx_->BeginDraw();

    // Base surface wash over true OS DWM Acrylic (DWMSBT_TRANSIENTWINDOW).
    if (req_.solid) {
      const D2D1_COLOR_F solidBg = req_.dark
        ? D2D1::ColorF(0x2C / 255.0f, 0x2C / 255.0f, 0x2C / 255.0f, contentAlpha)
        : D2D1::ColorF(1.0f, 1.0f, 1.0f, contentAlpha);
      d2dCtx_->Clear(solidBg);
    } else {
      // Let OS DWM Acrylic blur + luminosity show through cleanly while ensuring AA contrast.
      const D2D1_COLOR_F wash = req_.dark
        ? D2D1::ColorF(0x2C / 255.0f, 0x2C / 255.0f, 0x2C / 255.0f, 0.36f * contentAlpha)
        : D2D1::ColorF(0xFC / 255.0f, 0xFC / 255.0f, 0xFC / 255.0f, 0.48f * contentAlpha);
      d2dCtx_->Clear(wash);
    }

    // Subtle luminous inner specular edge on dark Acrylic flyouts.
    if (req_.dark && !req_.solid) {
      ComPtr<ID2D1SolidColorBrush> innerEdge;
      d2dCtx_->CreateSolidColorBrush(D2D1::ColorF(1.0f, 1.0f, 1.0f, 0.065f * contentAlpha), innerEdge.ReleaseAndGetAddressOf());
      if (innerEdge) {
        const D2D1_ROUNDED_RECT innerRr = D2D1::RoundedRect(
          D2D1::RectF(0.5f, 0.5f, widthDip_ - 0.5f, heightDip_ - 0.5f), 7.5f, 7.5f
        );
        d2dCtx_->DrawRoundedRectangle(innerRr, innerEdge.Get(), 1.0f);
      }
    }

    // Clip animated reveal region + scrollable viewport.
    const float clipTop = flippedUp_ ? heightDip_ * (1.0f - clipFraction) : 0.0f;
    const float clipBottom = flippedUp_ ? heightDip_ : heightDip_ * clipFraction;
    d2dCtx_->PushAxisAlignedClip(D2D1::RectF(0.0f, clipTop, widthDip_, clipBottom), D2D1_ANTIALIAS_MODE_PER_PRIMITIVE);

    ComPtr<ID2D1SolidColorBrush> brush;
    d2dCtx_->CreateSolidColorBrush(D2D1::ColorF(1.0f, 1.0f, 1.0f, 1.0f), brush.ReleaseAndGetAddressOf());

    const D2D1_COLOR_F textPrimary = req_.dark
      ? D2D1::ColorF(1.0f, 1.0f, 1.0f, contentAlpha)
      : D2D1::ColorF(0.0f, 0.0f, 0.0f, 0.8956f * contentAlpha);
    const D2D1_COLOR_F textDisabled = req_.dark
      ? D2D1::ColorF(1.0f, 1.0f, 1.0f, 0.3628f * contentAlpha)
      : D2D1::ColorF(0.0f, 0.0f, 0.0f, 0.3614f * contentAlpha);
    const D2D1_COLOR_F textDanger = req_.dark
      ? D2D1::ColorF(1.0f, 0x99 / 255.0f, 0xA4 / 255.0f, contentAlpha)
      : D2D1::ColorF(0xC4 / 255.0f, 0x2B / 255.0f, 0x1C / 255.0f, contentAlpha);
    const D2D1_COLOR_F accentPill = ColorFromRgba(req_.accentRgba, contentAlpha);

    const float itemRight = widthDip_ - kOuterPadX - (maxScrollDip_ > 0.0f ? 6.0f : 0.0f);

    for (int i = 0; i < static_cast<int>(req_.items.size()); ++i) {
      const auto& item = req_.items[i];
      const float top = ItemTopDip(i) - scrollDip_ + slideOffsetY;
      const float bottom = top + kItemHeight;
      if (bottom < -4.0f || top > heightDip_ + 4.0f) continue;

      const bool isSelected = (i == req_.selected);
      const bool isPressed = (i == pressedIndex_ && !item.disabled);
      const float hoverMix = std::clamp(item.hoverAlpha, 0.0f, 1.0f);

      // WinUI 3 SubtleFill state layer.
      float bgAlpha = 0.0f;
      if (isPressed) {
        bgAlpha = req_.dark ? 0.0419f : 0.0241f;
      } else if (isSelected) {
        const float restSel = req_.dark ? 0.0605f : 0.0373f;
        const float hoverSel = req_.dark ? 0.0837f : 0.0520f;
        bgAlpha = restSel + (hoverSel - restSel) * hoverMix;
      } else if (hoverMix > 0.005f) {
        bgAlpha = (req_.dark ? 0.0605f : 0.0373f) * hoverMix;
      }

      const D2D1_ROUNDED_RECT rowRect = D2D1::RoundedRect(
        D2D1::RectF(kOuterPadX, top, itemRight, bottom), kItemRadius, kItemRadius
      );
      if (bgAlpha > 0.001f && brush) {
        const float rgb = req_.dark ? 1.0f : 0.0f;
        brush->SetColor(D2D1::ColorF(rgb, rgb, rgb, bgAlpha * contentAlpha));
        d2dCtx_->FillRoundedRectangle(rowRect, brush.Get());
      }

      // Keyboard focus visual (WinUI 3 dual-stroke, shown only on keyboard navigation).
      if (keyboardMode_ && i == activeIndex_ && !item.disabled && brush) {
        const D2D1_COLOR_F focusOuter = req_.dark
          ? D2D1::ColorF(1.0f, 1.0f, 1.0f, contentAlpha)
          : D2D1::ColorF(0.0f, 0.0f, 0.0f, 0.8956f * contentAlpha);
        const D2D1_COLOR_F focusInner = req_.dark
          ? D2D1::ColorF(0.0f, 0.0f, 0.0f, 0.70f * contentAlpha)
          : D2D1::ColorF(1.0f, 1.0f, 1.0f, 0.70f * contentAlpha);
        brush->SetColor(focusInner);
        d2dCtx_->DrawRoundedRectangle(
          D2D1::RoundedRect(D2D1::RectF(kOuterPadX + 1.5f, top + 1.5f, itemRight - 1.5f, bottom - 1.5f), 3.0f, 3.0f),
          brush.Get(), 1.0f
        );
        brush->SetColor(focusOuter);
        d2dCtx_->DrawRoundedRectangle(
          D2D1::RoundedRect(D2D1::RectF(kOuterPadX + 0.5f, top + 0.5f, itemRight - 0.5f, bottom - 0.5f), 4.0f, 4.0f),
          brush.Get(), 1.5f
        );
      }

      // Label text.
      if (brush) {
        brush->SetColor(item.disabled ? textDisabled : (item.danger ? textDanger : textPrimary));
        const D2D1_RECT_F textRect = D2D1::RectF(
          kOuterPadX + kTextPadX,
          top,
          itemRight - kTextPadX,
          bottom
        );
        d2dCtx_->DrawTextW(
          item.label.c_str(),
          static_cast<UINT32>(item.label.size()),
          textFormat_.Get(),
          textRect,
          brush.Get(),
          D2D1_DRAW_TEXT_OPTIONS_CLIP
        );
      }
    }

    // Animated 3px x 16px WinUI 3 Accent selection pill.
    if (req_.selected >= 0 && req_.selected < static_cast<int>(req_.items.size()) && brush) {
      const float py = pillY_ - scrollDip_ + slideOffsetY;
      float stretch = 1.0f;
      if (!req_.reducedMotion) {
        const double elapsed = nowMs - pillAnimStartMs_;
        if (elapsed >= 0.0 && elapsed < kPillMoveMs) {
          const float u = static_cast<float>(elapsed / kPillMoveMs);
          stretch = 1.0f + 0.45f * std::sin(u * 3.14159265f);
        }
      }
      const float halfH = (kPillHeight * stretch) * 0.5f;
      const float midY = py + kPillHeight * 0.5f;
      const D2D1_ROUNDED_RECT pillRect = D2D1::RoundedRect(
        D2D1::RectF(kOuterPadX, midY - halfH, kOuterPadX + kPillWidth, midY + halfH),
        kPillRadius, kPillRadius
      );
      brush->SetColor(accentPill);
      d2dCtx_->FillRoundedRectangle(pillRect, brush.Get());
    }

    // WinUI 3 Overlay scrollbar thumb when list overflows.
    if (maxScrollDip_ > 0.0f && brush) {
      const float trackH = heightDip_ - 8.0f;
      const float thumbH = std::max(24.0f, trackH * (heightDip_ / contentHeightDip_));
      const float thumbY = 4.0f + (trackH - thumbH) * (scrollDip_ / maxScrollDip_);
      const float thumbX = widthDip_ - kScrollThumbMargin - kScrollThumbWidth;
      const float rgb = req_.dark ? 1.0f : 0.0f;
      brush->SetColor(D2D1::ColorF(rgb, rgb, rgb, (req_.dark ? 0.42f : 0.36f) * contentAlpha));
      d2dCtx_->FillRoundedRectangle(
        D2D1::RoundedRect(D2D1::RectF(thumbX, thumbY, thumbX + kScrollThumbWidth, thumbY + thumbH), 1.5f, 1.5f),
        brush.Get()
      );
    }

    d2dCtx_->PopAxisAlignedClip();

    HRESULT hr = d2dCtx_->EndDraw();
    if (hr == D2DERR_RECREATE_TARGET) {
      gGraphics.Reset();
      return;
    }
    swapChain_->Present(1, 0);
  }

  LRESULT OnMessage(UINT msg, WPARAM wParam, LPARAM lParam) {
    switch (msg) {
      case WM_MOUSEACTIVATE:
        return MA_NOACTIVATE;

      case WM_ERASEBKGND:
        return 1;

      case WM_PAINT: {
        PAINTSTRUCT ps{};
        BeginPaint(hwnd_, &ps);
        RenderFrame();
        EndPaint(hwnd_, &ps);
        return 0;
      }

      case WM_TIMER: {
        if (wParam == TIMER_ANIM) {
          const double now = NowMs();
          const bool keepRunning = StepAnimations(now);
          if (!hwnd_) return 0; // Destroyed on close completion.
          RenderFrame();
          if (!keepRunning) {
            KillTimer(hwnd_, TIMER_ANIM);
          }
        }
        return 0;
      }

      case WM_MOUSEMOVE: {
        if (closing_) return 0;
        if (!trackingMouseLeave_) {
          TRACKMOUSEEVENT tme{sizeof(tme), TME_LEAVE, hwnd_, 0};
          TrackMouseEvent(&tme);
          trackingMouseLeave_ = true;
        }
        keyboardMode_ = false;
        const float yDip = static_cast<float>(GET_Y_LPARAM(lParam)) / scale_;
        const int nextHover = HitTestItem(yDip);
        if (nextHover != hoverIndex_) {
          hoverIndex_ = nextHover;
          if (nextHover >= 0 && !req_.items[nextHover].disabled) {
            activeIndex_ = nextHover;
          }
          SetTimer(hwnd_, TIMER_ANIM, 8, nullptr);
          RenderFrame();
        }
        return 0;
      }

      case WM_MOUSELEAVE: {
        trackingMouseLeave_ = false;
        if (hoverIndex_ != -1) {
          hoverIndex_ = -1;
          pressedIndex_ = -1;
          SetTimer(hwnd_, TIMER_ANIM, 8, nullptr);
          RenderFrame();
        }
        return 0;
      }

      case WM_LBUTTONDOWN: {
        if (closing_) return 0;
        const float yDip = static_cast<float>(GET_Y_LPARAM(lParam)) / scale_;
        const int idx = HitTestItem(yDip);
        if (idx >= 0 && !req_.items[idx].disabled) {
          pressedIndex_ = idx;
          SetCapture(hwnd_);
          RenderFrame();
        }
        return 0;
      }

      case WM_LBUTTONUP: {
        if (GetCapture() == hwnd_) ReleaseCapture();
        if (closing_) return 0;
        const float yDip = static_cast<float>(GET_Y_LPARAM(lParam)) / scale_;
        const int idx = HitTestItem(yDip);
        const int down = pressedIndex_;
        pressedIndex_ = -1;
        if (idx >= 0 && idx == down && !req_.items[idx].disabled) {
          CommitSelection(idx);
        } else {
          RenderFrame();
        }
        return 0;
      }

      case WM_MOUSEWHEEL: {
        if (closing_ || maxScrollDip_ <= 0.0f) return 0;
        const short wheelDelta = GET_WHEEL_DELTA_WPARAM(wParam);
        const float step = (static_cast<float>(-wheelDelta) / 120.0f) * kRowPitch * 2.5f;
        targetScrollDip_ = std::clamp(targetScrollDip_ + step, 0.0f, maxScrollDip_);
        if (req_.reducedMotion) scrollDip_ = targetScrollDip_;
        SetTimer(hwnd_, TIMER_ANIM, 8, nullptr);
        RenderFrame();
        return 0;
      }

      case WM_CANCELMODE:
      case WM_ACTIVATEAPP:
        if (msg == WM_CANCELMODE || wParam == FALSE) {
          BeginClose(-1, true);
        }
        return 0;

      case WM_DESTROY:
        UninstallHooks();
        return 0;

      default:
        return DefWindowProcW(hwnd_, msg, wParam, lParam);
    }
  }
};

} // namespace

extern "C" {

__declspec(dllexport) int jiran_win_native_version(void) {
  return 1;
}

__declspec(dllexport) int jiran_win_get_accent_palette(unsigned char* out32) {
  if (!out32) return 0;
  DWORD size = 32;
  DWORD type = 0;
  LSTATUS status = RegGetValueW(
    HKEY_CURRENT_USER,
    L"Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Accent",
    L"AccentPalette",
    RRF_RT_REG_BINARY,
    &type,
    out32,
    &size
  );
  return (status == ERROR_SUCCESS && size >= 28) ? 1 : 0;
}

__declspec(dllexport) int jiran_win_animations_enabled(void) {
  BOOL enabled = TRUE;
  if (!SystemParametersInfoW(SPI_GETCLIENTAREAANIMATION, 0, &enabled, 0)) {
    return 1;
  }
  return enabled ? 1 : 0;
}

__declspec(dllexport) int jiran_win_popup_open(uintptr_t ownerHwndValue, const char* requestJsonUtf8) {
  gLastStage = 0;
  gLastHr = 0;
  HWND owner = reinterpret_cast<HWND>(ownerHwndValue);
  if (!owner || !IsWindow(owner) || !requestJsonUtf8) { gLastStage = 1; return 0; }

  if (gActivePopup) {
    gActivePopup->CloseImmediately();
  }

  PopupRequest req;
  JsonReader reader(requestJsonUtf8);
  if (!reader.ParseRequest(req)) { gLastStage = 2; return 0; }

  auto* popup = new NativePopupWindow(owner, std::move(req));
  gActivePopup = popup;
  if (!popup->Open()) {
    if (gLastStage == 0) gLastStage = 20;
    if (gActivePopup == popup) gActivePopup = nullptr;
    delete popup;
    return 0;
  }
  return 1;
}

__declspec(dllexport) uint32_t jiran_win_last_error_stage(void) {
  return gLastStage;
}

__declspec(dllexport) int32_t jiran_win_last_error_hr(void) {
  return static_cast<int32_t>(gLastHr);
}

__declspec(dllexport) void jiran_win_popup_close(void) {
  if (gActivePopup) {
    gActivePopup->CloseImmediately();
  }
}

} // extern "C"
