#import <AppKit/AppKit.h>
#import <QuartzCore/QuartzCore.h>
#if __MAC_OS_X_VERSION_MAX_ALLOWED >= 260100
#import <Accessibility/AXSettings.h>
#endif
#import <objc/message.h>
#import <objc/runtime.h>

// Electron's content view exposes the web area, but skips native controls
// inserted alongside it. Keep the existing window elements and publish only
// the current, unignored AppKit children (including segmented cells).
void JiranUpdateToolbarAccessibility(void *handle, const uintptr_t *items, size_t count) {
    @autoreleasepool {
        NSView *content = (__bridge NSView *)handle;
        NSWindow *window = content.window;
        if (!window) return;
        static char key;
        NSArray *previous = objc_getAssociatedObject(window, &key);
        if (!previous && !count) return;
        NSMutableArray *base = [window.accessibilityChildren mutableCopy];
        if (!base.count) return;
        if (previous) [base removeObjectsInArray:previous];
        NSMutableArray *views = [NSMutableArray arrayWithCapacity:count];
        for (size_t i = 0; i < count; ++i) {
            NSView *control = (__bridge NSView *)(void *)items[i];
            if (control.window == window && !control.hiddenOrHasHiddenAncestor) [views addObject:control];
        }
        NSMutableArray *added = [NSAccessibilityUnignoredChildren(views) mutableCopy];
        [added removeObjectsInArray:base];
        if ([added isEqualToArray:previous] || (!previous && !added.count)) return;
        window.accessibilityChildren = [added arrayByAddingObjectsFromArray:base];
        objc_setAssociatedObject(window, &key, added.count ? added : nil, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
        // Do not announce the entire set as new items on every scroll.
        NSAccessibilityPostNotification(window, NSAccessibilityLayoutChangedNotification);
    }
}

// The app theme can differ from the desktop. Resolve dynamic NSColors within
// each drawing appearance, without changing NSApp or a window's appearance.
static NSDictionary *JiranColors(NSAppearanceName name) {
    NSMutableDictionary *colors = [NSMutableDictionary dictionary];
    [[NSAppearance appearanceNamed:name] performAsCurrentDrawingAppearance:^{
        NSDictionary<NSString *, NSColor *> *roles = @{
            @"accent": NSColor.controlAccentColor, @"label": NSColor.labelColor,
            @"focus": NSColor.keyboardFocusIndicatorColor,
            @"selection": NSColor.selectedContentBackgroundColor,
            @"selection-ink": NSColor.alternateSelectedControlTextColor,
            @"separator": NSColor.separatorColor, @"window": NSColor.windowBackgroundColor,
            @"canvas": NSColor.underPageBackgroundColor, @"panel": NSColor.controlBackgroundColor,
            @"blue": NSColor.systemBlueColor, @"purple": NSColor.systemPurpleColor,
            @"teal": NSColor.systemTealColor, @"orange": NSColor.systemOrangeColor,
            @"pink": NSColor.systemPinkColor, @"green": NSColor.systemGreenColor,
            @"indigo": NSColor.systemIndigoColor, @"brown": NSColor.systemBrownColor,
            @"red": NSColor.systemRedColor
        };
        for (NSString *key in roles) {
            NSColor *color = [roles[key] colorUsingColorSpace:NSColorSpace.sRGBColorSpace];
            if (!color) continue;
            colors[key] = [NSString stringWithFormat:@"#%02lX%02lX%02lX%02lX",
                lround(color.redComponent * 255), lround(color.greenComponent * 255),
                lround(color.blueComponent * 255), lround(color.alphaComponent * 255)];
        }
    }];
    return colors;
}

size_t JiranReadColors(void *output, size_t capacity) {
    @autoreleasepool {
        BOOL contrast = NSWorkspace.sharedWorkspace.accessibilityDisplayShouldIncreaseContrast;
        // The dedicated Show Borders setting is independent of contrast on
        // macOS 27. Older systems keep the contrast-based fallback.
        BOOL showBorders = contrast;
        NSString *notification = @"";
#if __MAC_OS_X_VERSION_MAX_ALLOWED >= 260100
        if (@available(macOS 26.1, *)) {
            showBorders = AXShowBordersEnabled();
            notification = AXShowBordersEnabledStatusDidChangeNotification;
        }
#endif
        NSDictionary *pair = @{
            @"showBorders": @(showBorders),
            @"borderNotification": notification,
            @"light": JiranColors(contrast ? NSAppearanceNameAccessibilityHighContrastAqua : NSAppearanceNameAqua),
            @"dark": JiranColors(contrast ? NSAppearanceNameAccessibilityHighContrastDarkAqua : NSAppearanceNameDarkAqua)
        };
        NSData *json = [NSJSONSerialization dataWithJSONObject:pair options:0 error:NULL];
        if (!output || json.length > capacity) return 0;
        [json getBytes:output length:json.length];
        return json.length;
    }
}

// Keep ABI-sensitive alignment and CoreAnimation transitions in compiled AppKit
// code rather than hardcoding architecture-varying enum values in JavaScript.
@implementation NSTextField (JiranPopoverLayout)
- (void)jiranAlignTrailing {
    self.alignment = NSTextAlignmentRight;
}
@end

@implementation NSView (JiranGlassTransition)
- (void)jiranNotifyActionTitleChanged {
    for (id item in NSAccessibilityUnignoredChildren(@[self])) {
        NSAccessibilityPostNotification(item, NSAccessibilityTitleChangedNotification);
    }
    if (!NSWorkspace.sharedWorkspace.voiceOverEnabled || self.window.firstResponder != self) return;
    NSString *label = self.accessibilityLabel;
    dispatch_async(dispatch_get_main_queue(), ^{
        if (self.window.firstResponder != self || self.hiddenOrHasHiddenAncestor ||
            ![label isEqualToString:self.accessibilityLabel]) return;
        NSAccessibilityPostNotificationWithUserInfo(self.window, NSAccessibilityAnnouncementRequestedNotification,
            @{NSAccessibilityAnnouncementKey: label, NSAccessibilityPriorityKey: @(NSAccessibilityPriorityMedium)});
    });
}

- (void)jiranApplyContinuousCorners {
    self.wantsLayer = YES;
    if (@available(macOS 10.15, *)) {
        self.layer.cornerCurve = kCACornerCurveContinuous;
    }
}

- (void)jiranSetAlignmentFrame:(NSRect)targetRect {
    NSRect aligned = targetRect;
    // Preserve the full hit area of a square toolbar action. Fitting the
    // frame to the image's intrinsic height shrinks the bezel with it.
    BOOL popup = [self isKindOfClass:NSPopUpButton.class];
    if (!popup && [self isKindOfClass:NSButton.class] && fabs(NSWidth(targetRect) - NSHeight(targetRect)) <= 1.0) {
        NSButton *button = (NSButton *)self;
        if (@available(macOS 11.0, *)) {
            if (!button.symbolConfiguration) {
                button.symbolConfiguration = [NSImageSymbolConfiguration configurationWithPointSize:14 weight:NSFontWeightRegular];
            }
        }
    } else if (popup || [self isKindOfClass:NSButton.class]) {
        NSSize intrinsic = self.intrinsicContentSize;
        NSEdgeInsets insets = self.alignmentRectInsets;
        if (intrinsic.height > 0 && intrinsic.height != NSViewNoIntrinsicMetric) {
            CGFloat intrinsicAlignedH = intrinsic.height - insets.top - insets.bottom;
            if (intrinsicAlignedH > 0 && fabs(intrinsicAlignedH - aligned.size.height) > 0.5) {
                aligned.origin.y += round((aligned.size.height - intrinsicAlignedH) * 0.5);
                aligned.size.height = intrinsicAlignedH;
            }
        }
    }
    self.frame = [self frameForAlignmentRect:aligned];
}

- (void)jiranFadeIn:(double)duration {
    if (duration <= 0) {
        self.alphaValue = 1.0;
        return;
    }
    self.alphaValue = 0.0;
    [NSAnimationContext runAnimationGroup:^(NSAnimationContext *ctx) {
        ctx.duration = duration;
        ctx.timingFunction = [CAMediaTimingFunction functionWithControlPoints:0.22f :1.0f :0.36f :1.0f];
        self.animator.alphaValue = 1.0;
    }];
}
@end

// AppKit owns pointer tracking and the entire selection transition. The
// toolbar also supports arrow navigation when it is first responder.
@interface JiranSegments : NSSegmentedControl
@end
@implementation JiranSegments
- (BOOL)mouseDownCanMoveWindow { return NO; }
- (BOOL)acceptsFirstMouse:(NSEvent *)event { return YES; }

// Use AppKit's label metrics, including localized titles and bezel insets.
// The renderer reserves the slot. Never draw into a neighbouring control.
- (BOOL)jiranFitSlot:(NSRect)slot {
    self.segmentDistribution = NSSegmentDistributionFillProportionally;
    NSControlSize sizes[] = { self.controlSize, NSControlSizeRegular, NSControlSizeSmall };
    for (NSUInteger i = 0; i < sizeof(sizes) / sizeof(sizes[0]); i++) {
        self.controlSize = sizes[i];
        NSSize natural = self.intrinsicContentSize;
        NSSize fitting = self.fittingSize;
        CGFloat width = ceil(MAX(natural.width, fitting.width));
        CGFloat height = ceil(MAX(natural.height, fitting.height));
        if (width <= 0 || height <= 0 || width > NSWidth(slot) || height > NSHeight(slot)) continue;
        self.frame = NSMakeRect(NSMinX(slot), NSMidY(slot) - height / 2, NSWidth(slot), height);
        return YES;
    }
    return NO;
}

// A tab's intrinsic width includes generous toolbar padding. Let AppKit
// share the available padding across the labels before reducing the size.
- (BOOL)jiranFitGlassSlot:(NSRect)slot {
    self.segmentDistribution = NSSegmentDistributionFill;
    CGFloat height = ceil(self.intrinsicContentSize.height);
    NSFont *font = [NSFont systemFontOfSize:self.font.pointSize weight:NSFontWeightSemibold];
    CGFloat minimum = 0;
    for (NSInteger i = 0; i < self.segmentCount; i++) {
        NSString *label = [self labelForSegment:i];
        [self setToolTip:label forSegment:i];
        minimum += ceil([label sizeWithAttributes:@{NSFontAttributeName:font}].width) + 16;
    }
    if (height <= 0 || height > NSHeight(slot) || minimum > NSWidth(slot)) {
        return [self jiranFitSlot:slot];
    }
    self.frame = NSMakeRect(NSMinX(slot), NSMidY(slot) - height / 2, NSWidth(slot), height);
    return YES;
}

- (void)keyDown:(NSEvent *)event {
    NSEventModifierFlags modifiers = NSEventModifierFlagCommand | NSEventModifierFlagControl |
        NSEventModifierFlagOption | NSEventModifierFlagShift;
    if (!self.enabled || (event.modifierFlags & modifiers) ||
        (event.keyCode != 123 && event.keyCode != 124)) {
        [super keyDown:event];
        return;
    }
    NSInteger step = event.keyCode == 124 ? 1 : -1;
    if (self.userInterfaceLayoutDirection == NSUserInterfaceLayoutDirectionRightToLeft) step = -step;
    for (NSInteger i = self.selectedSegment + step; i >= 0 && i < self.segmentCount; i += step) {
        if (![self isEnabledForSegment:i]) continue;
        self.selectedSegment = i;
        [self sendAction:self.action to:self.target];
        break;
    }
}

@end

// A single glass surface hosts a group of standard controls. The renderer
// owns the selection and resolves each button index against its current rows.
API_AVAILABLE(macos(26.0))
@interface JiranCompareBar : NSView
@property(nonatomic, weak) id target;
@property(nonatomic) SEL action;
@property(nonatomic) NSInteger actionIndex;
@property(nonatomic, strong) NSTextField *summary;
@property(nonatomic, strong) NSButton *startButton, *clearButton;
@property(nonatomic, strong) NSMutableArray<NSButton *> *chips;
@end

@implementation JiranCompareBar
- (void)jiranConfigureGlass:(NSGlassEffectView *)glass {
    glass.style = NSGlassEffectViewStyleRegular;
}

- (void)activate:(NSButton *)sender {
    self.actionIndex = sender.tag;
    [NSApp sendAction:self.action to:self.target from:self];
}

- (NSButton *)button:(NSString *)title index:(NSInteger)index {
    NSButton *button = [NSButton buttonWithTitle:title target:self action:@selector(activate:)];
    button.tag = index;
    if (@available(macOS 26.0, *)) {
        button.bezelStyle = NSBezelStylePush;
    } else {
        button.bezelStyle = NSBezelStyleFlexiblePush;
    }
    button.borderShape = NSControlBorderShapeCapsule;
    button.lineBreakMode = NSLineBreakByTruncatingMiddle;
    [self addSubview:button];
    return button;
}

- (BOOL)configure:(NSString *)payload {
    NSDictionary *data = [NSJSONSerialization JSONObjectWithData:[payload dataUsingEncoding:NSUTF8StringEncoding]
                                                        options:0 error:nil];
    if (!data) return NO;
    NSArray<NSString *> *models = data[@"models"];
    BOOL animateInsertion = self.summary && [data[@"animate"] boolValue]
        && !NSWorkspace.sharedWorkspace.accessibilityDisplayShouldReduceMotion
        && !NSWorkspace.sharedWorkspace.accessibilityDisplayShouldReduceTransparency
        && !NSWorkspace.sharedWorkspace.accessibilityDisplayShouldIncreaseContrast;
    if (!self.summary) {
        self.summary = [NSTextField labelWithString:data[@"label"]];
        self.summary.font = [NSFont monospacedDigitSystemFontOfSize:13 weight:NSFontWeightMedium];
        [self addSubview:self.summary];
        self.chips = [NSMutableArray array];
    }
    self.summary.stringValue = data[@"label"];
    while (self.chips.count > models.count) {
        [self.chips.lastObject removeFromSuperview];
        [self.chips removeLastObject];
    }
    for (NSUInteger i = 0; i < models.count; i++) {
        NSString *model = models[i];
        if (i == self.chips.count) {
            NSButton *chip = [self button:model index:2 + i];
            chip.image = [NSImage imageWithSystemSymbolName:@"xmark" accessibilityDescription:nil];
            chip.imagePosition = NSImageTrailing;
            chip.imageScaling = NSImageScaleProportionallyDown;
            chip.font = [NSFont systemFontOfSize:12];
            [self.chips addObject:chip];
            if (animateInsertion) [chip jiranFadeIn:.12];
        }
        NSButton *chip = self.chips[i];
        chip.title = model;
        chip.toolTip = [NSString stringWithFormat:@"%@ %@", data[@"remove"], model];
        chip.accessibilityLabel = chip.toolTip;
    }
    if (models.count) {
        if (!self.clearButton) self.clearButton = [self button:data[@"clear"] index:1];
        self.clearButton.title = data[@"clear"];
        self.clearButton.bordered = NO;
        self.clearButton.contentTintColor = NSColor.labelColor;
    } else if (self.clearButton) {
        [self.clearButton removeFromSuperview];
        self.clearButton = nil;
    }
    if (!self.startButton) self.startButton = [self button:data[@"start"] index:0];
    self.startButton.title = data[@"start"];
    self.startButton.enabled = models.count >= 2;
    self.startButton.bezelColor = self.startButton.enabled ? NSColor.controlAccentColor : nil;
    self.needsLayout = YES;
    return YES;
}

- (void)layout {
    [super layout];
    if (!self.startButton) return;
    CGFloat mid = NSMidY(self.bounds);
    CGFloat startHeight = 32;
    CGFloat right = NSWidth(self.bounds) - round(mid - startHeight / 2);
    CGFloat startWidth = ceil(self.startButton.intrinsicContentSize.width) + 14;
    self.startButton.frame = NSMakeRect(right - startWidth, mid - startHeight / 2, startWidth, startHeight);
    right -= startWidth + 8;
    if (self.clearButton) {
        CGFloat width = ceil(self.clearButton.intrinsicContentSize.width) + 10;
        self.clearButton.frame = NSMakeRect(right - width, mid - 14, width, 28);
        right -= width + 8;
    }
    NSSize size = self.summary.intrinsicContentSize;
    self.summary.frame = NSMakeRect(18, round(mid - size.height / 2), ceil(size.width), size.height);
    CGFloat x = NSMaxX(self.summary.frame) + 10;
    NSInteger remaining = self.chips.count;
    // Reserve short names first so a long name gets the same space in
    // either selection order. Keep the buttons in their original order.
    CGFloat limit = CGFLOAT_MAX;
    if (remaining) {
        CGFloat available = right - x - 6 * (remaining - 1);
        NSMutableArray<NSNumber *> *widths = [NSMutableArray array];
        for (NSButton *chip in self.chips) [widths addObject:@(ceil(chip.intrinsicContentSize.width) + 10)];
        [widths sortUsingSelector:@selector(compare:)];
        NSInteger count = remaining;
        for (NSNumber *width in widths) {
            limit = floor(available / count);
            if (width.doubleValue >= limit) break;
            available -= width.doubleValue;
            count--;
        }
    }
    for (NSButton *chip in self.chips) {
        CGFloat width = MAX(0, MIN(limit, ceil(chip.intrinsicContentSize.width) + 10));
        chip.frame = NSMakeRect(x, mid - 13, width, 26);
        x += width + 6;
    }
}
@end


// AppKit draws, positions and animates the popover. Keep the parent toolbar
// usable while the user adjusts a filter and a date range independently.
@interface JiranPopover : NSPopover
@property(nonatomic) BOOL dateEditor;
@property(nonatomic) NSRect trigger;
@property(nonatomic, weak) NSView *anchorView;
@property(nonatomic, strong) id monitor;
@end

@implementation JiranPopover
- (void)setCalendarOpen:(BOOL)open {
    if (!self.isShown || self.dateEditor) return;
    NSRect anchor = self.trigger;
    if (open) {
        // Both buttons are on the trailing edge. Leave the calendar room.
        anchor.origin.x = MAX(NSMinX(self.anchorView.bounds), anchor.origin.x - 396);
    }
    self.positioningRect = anchor;
}

- (void)stopTracking {
    if (self.monitor) [NSEvent removeMonitor:self.monitor];
    self.monitor = nil;
    [NSNotificationCenter.defaultCenter removeObserver:self];
}

- (void)dealloc { [self stopTracking]; }
- (void)didClose:(NSNotification *)note { [self stopTracking]; }
- (void)dismiss:(NSNotification *)note { [self close]; }

- (void)showRelativeToRect:(NSRect)anchor ofView:(NSView *)view preferredEdge:(NSRectEdge)edge {
    NSWindow *parent = view.window;
    if (!parent.visible || !parent.screen) return;
    self.trigger = anchor;
    self.anchorView = view;
    self.behavior = NSPopoverBehaviorApplicationDefined;
    [super showRelativeToRect:anchor ofView:view preferredEdge:edge];
    if (!self.isShown) return;
    NSView *form = self.contentViewController.view;
    if (self.dateEditor) {
        [form.window makeKeyWindow];
        for (NSView *field in form.subviews) {
            if ([field isKindOfClass:NSDatePicker.class]) {
                [form.window makeFirstResponder:field];
                break;
            }
        }
    }
    NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
    [center addObserver:self selector:@selector(didClose:) name:NSPopoverDidCloseNotification object:self];
    [center addObserver:self selector:@selector(dismiss:) name:NSApplicationDidResignActiveNotification object:NSApp];
    [center addObserver:self selector:@selector(dismiss:) name:NSWindowWillMiniaturizeNotification object:parent];
    __weak JiranPopover *weakSelf = self;
    self.monitor = [NSEvent addLocalMonitorForEventsMatchingMask:
        NSEventMaskLeftMouseDown | NSEventMaskRightMouseDown | NSEventMaskOtherMouseDown | NSEventMaskKeyDown
        handler:^NSEvent *(NSEvent *event) {
            JiranPopover *host = weakSelf;
            if (!host.isShown || [NSRunLoop.currentRunLoop.currentMode isEqualToString:NSEventTrackingRunLoopMode]) return event;
            NSWindow *owner = host.anchorView.window;
            NSWindow *popup = host.contentViewController.view.window;
            if (event.window != popup && event.window != owner) return event;
            if (event.type == NSEventTypeKeyDown) {
                if (event.keyCode == 53) {
                    [host close];
                    return nil;
                }
                if (event.window == owner && event.keyCode == 48) {
                    [popup makeKeyWindow];
                    [popup selectNextKeyView:nil];
                    return nil;
                }
            } else if (event.window == owner) {
                NSRect button = [host.anchorView convertRect:host.trigger toView:nil];
                // The trigger toggles on mouse-up, even after a long press.
                if (event.type == NSEventTypeLeftMouseDown && NSPointInRect(event.locationInWindow, button)) return event;
                if (host.dateEditor || event.locationInWindow.y < NSMinY(button)) [host close];
            }
            return event;
        }];
}
@end

// Transparent non-interactive host view used for native sidebar backdrop layers
// positioned below Chromium's WebContentsView so it never intercepts clicks or drags.
@interface JiranPassthroughView : NSView
@end

@implementation JiranPassthroughView
- (instancetype)initWithFrame:(NSRect)frameRect {
    self = [super initWithFrame:frameRect];
    if (self) {
        self.wantsLayer = YES;
        self.layer.backgroundColor = NSColor.clearColor.CGColor;
    }
    return self;
}
- (BOOL)isOpaque { return NO; }
- (BOOL)mouseDownCanMoveWindow { return NO; }
- (NSView *)hitTest:(NSPoint)point { return nil; }
@end

// Non-interactive passthrough NSVisualEffectView used beneath the floating
// Liquid Glass sidebar so macOS Desktop/Wallpaper Tinting supplies the live
// desktop wallpaper hue while blocking underlying app windows from bleeding
// text straight through the sidebar.
@interface JiranWallpaperUnderlayView : NSVisualEffectView
@end

@implementation JiranWallpaperUnderlayView
- (BOOL)mouseDownCanMoveWindow { return NO; }
- (NSView *)hitTest:(NSPoint)point { return nil; }
@end

typedef NS_ENUM(NSInteger, JiranUnderlayPolicy) {
    JiranUnderlayPolicyWindowBackground = 0,
    JiranUnderlayPolicySidebar = 1,
    JiranUnderlayPolicyUnderWindow = 2,
    JiranUnderlayPolicyNone = 3,
};

static JiranUnderlayPolicy jiranSidebarUnderlayPolicy(void) {
    NSString *raw = NSProcessInfo.processInfo.environment[@"JIRAN_MACOS_SIDEBAR_UNDERLAY"];
    if (!raw.length) return JiranUnderlayPolicySidebar;
    NSString *mode = raw.lowercaseString;
    if ([mode isEqualToString:@"sidebar"]) return JiranUnderlayPolicySidebar;
    if ([mode isEqualToString:@"under-window"] || [mode isEqualToString:@"underwindow"]) {
        return JiranUnderlayPolicyUnderWindow;
    }
    if ([mode isEqualToString:@"none"] || [mode isEqualToString:@"off"]) {
        return JiranUnderlayPolicyNone;
    }
    return JiranUnderlayPolicyWindowBackground;
}

static NSVisualEffectMaterial jiranMaterialForUnderlayPolicy(JiranUnderlayPolicy policy) {
    switch (policy) {
        case JiranUnderlayPolicySidebar:
            return NSVisualEffectMaterialSidebar;
        case JiranUnderlayPolicyUnderWindow:
            return NSVisualEffectMaterialUnderWindowBackground;
        case JiranUnderlayPolicyWindowBackground:
        case JiranUnderlayPolicyNone:
        default:
            return NSVisualEffectMaterialWindowBackground;
    }
}

static BOOL jiranIsDarkAppearance(NSView *view) {
    NSAppearance *effective = view.effectiveAppearance ?: NSApp.effectiveAppearance;
    if (!effective) return NO;
    NSAppearanceName match = [effective bestMatchFromAppearancesWithNames:@[
        NSAppearanceNameAqua,
        NSAppearanceNameDarkAqua
    ]];
    return [match isEqualToString:NSAppearanceNameDarkAqua];
}

static NSImage *jiranRoundedMaskImage(CGFloat radius) {
    if (radius <= 0.5) return nil;
    CGFloat edge = ceil(radius) * 2.0 + 2.0;
    NSSize size = NSMakeSize(edge, edge);
    NSImage *image = [NSImage imageWithSize:size flipped:NO drawingHandler:^BOOL(NSRect dstRect) {
        [NSColor.blackColor setFill];
        [[NSBezierPath bezierPathWithRoundedRect:dstRect xRadius:radius yRadius:radius] fill];
        return YES;
    }];
    image.capInsets = NSEdgeInsetsMake(radius, radius, radius, radius);
    image.resizingMode = NSImageResizingModeStretch;
    return image;
}

typedef NS_ENUM(NSInteger, JiranSidebarBackdropMode) {
    JiranSidebarBackdropModeNone = 0,
    JiranSidebarBackdropModeSplitView = 1,
    JiranSidebarBackdropModeGlassPublic = 3,
};

static NSView *jiranFindGlassDescendant(NSView *root, Class glassClass) {
    if (!root || !glassClass) return nil;
    if ([root isKindOfClass:glassClass]) return root;
    for (NSView *subview in root.subviews) {
        NSView *found = jiranFindGlassDescendant(subview, glassClass);
        if (found) return found;
    }
    return nil;
}

// macOS 26/27 native Liquid Glass sidebar backdrop container:
// - Underlay: system sidebar material diffuses colors from behind the window.
// - Path A (preferred): public AppKit NSSplitViewController + sidebar
//   NSSplitViewItem, accepted only after verifying at runtime that AppKit
//   attaches a live glass platter whose geometry aligns with the renderer slot.
// - Path B (public fallback): public NSGlassEffectViewStyleRegular (0) paired
//   with achromatic luminance calibration.
API_AVAILABLE(macos(26.0))
@interface JiranSidebarBackdrop : NSView
@property(nonatomic, readonly) NSInteger jiranBackdropMode;
@property(nonatomic, strong) JiranWallpaperUnderlayView *wallpaperUnderlay;
@property(nonatomic) CGFloat underlayCornerRadius;
@property(nonatomic, strong) NSSplitViewController *splitController;
@property(nonatomic, strong) NSSplitViewItem *sidebarItem;
@property(nonatomic, weak) NSView *splitGlassView;
@property(nonatomic, strong) NSGlassEffectView *fallbackGlassView;
@property(nonatomic) BOOL splitViewIncompatible;
@property(nonatomic) BOOL floating;
@end

@implementation JiranSidebarBackdrop
- (instancetype)initWithFrame:(NSRect)frameRect {
    self = [super initWithFrame:frameRect];
    if (self) {
        self.wantsLayer = YES;
        self.layer.backgroundColor = NSColor.clearColor.CGColor;
        _jiranBackdropMode = JiranSidebarBackdropModeNone;
        _underlayCornerRadius = -1.0;
    }
    return self;
}

- (BOOL)isOpaque { return NO; }
- (BOOL)mouseDownCanMoveWindow { return NO; }
- (NSView *)hitTest:(NSPoint)point { return nil; }

- (void)teardownWallpaperUnderlay {
    if (self.wallpaperUnderlay) {
        [self.wallpaperUnderlay removeFromSuperview];
        self.wallpaperUnderlay = nil;
    }
    self.underlayCornerRadius = -1.0;
}

- (void)teardownSplitController {
    if (self.splitController) {
        [self.splitController.view removeFromSuperview];
        self.splitController = nil;
    }
    self.sidebarItem = nil;
    self.splitGlassView = nil;
}

- (void)teardownFallbackGlass {
    if (self.fallbackGlassView) {
        [self.fallbackGlassView removeFromSuperview];
        self.fallbackGlassView = nil;
    }
}

- (void)applyGlassTintForCurrentAppearance:(NSGlassEffectView *)glass {
    if (!glass) return;
    if (jiranIsDarkAppearance(self)) {
        glass.tintColor = nil;
    } else {
        // Keep text legible over saturated backgrounds in light appearance.
        glass.tintColor = [NSColor.whiteColor colorWithAlphaComponent:0.32];
    }
}

- (void)syncWallpaperUnderlayWithRect:(NSRect)localRect cornerRadius:(CGFloat)cornerRadius {
    JiranUnderlayPolicy policy = jiranSidebarUnderlayPolicy();
    if (policy == JiranUnderlayPolicyNone) {
        [self teardownWallpaperUnderlay];
        return;
    }

    CGFloat clampedRadius = MIN(MAX(0.0, cornerRadius), MIN(NSWidth(localRect) * 0.5, NSHeight(localRect) * 0.5));
    NSVisualEffectMaterial material = jiranMaterialForUnderlayPolicy(policy);
    BOOL createdNow = NO;
    if (!self.wallpaperUnderlay) {
        JiranWallpaperUnderlayView *underlay = [[JiranWallpaperUnderlayView alloc] initWithFrame:localRect];
        underlay.autoresizingMask = NSViewHeightSizable;
        underlay.material = material;
        underlay.blendingMode = NSVisualEffectBlendingModeBehindWindow;
        underlay.state = NSVisualEffectStateFollowsWindowActiveState;
        underlay.wantsLayer = YES;
        if (@available(macOS 10.15, *)) {
            underlay.layer.cornerCurve = kCACornerCurveContinuous;
        }
        underlay.layer.masksToBounds = YES;
        [self addSubview:underlay positioned:NSWindowBelow relativeTo:nil];
        self.wallpaperUnderlay = underlay;
        self.underlayCornerRadius = -1.0;
        createdNow = YES;
    }

    JiranWallpaperUnderlayView *underlay = self.wallpaperUnderlay;
    underlay.frame = localRect;
    underlay.material = material;
    underlay.blendingMode = NSVisualEffectBlendingModeBehindWindow;
    underlay.state = NSVisualEffectStateFollowsWindowActiveState;
    underlay.layer.cornerRadius = clampedRadius;
    if (fabs(self.underlayCornerRadius - clampedRadius) > 0.25) {
        underlay.maskImage = jiranRoundedMaskImage(clampedRadius);
        self.underlayCornerRadius = clampedRadius;
    }
    if (createdNow) {
        underlay.appearance = nil;
        underlay.needsLayout = YES;
        [underlay layoutSubtreeIfNeeded];
    }
    [underlay setNeedsDisplay:YES];
}

- (void)viewDidChangeEffectiveAppearance {
    [super viewDidChangeEffectiveAppearance];
    if (self.fallbackGlassView) {
        [self applyGlassTintForCurrentAppearance:self.fallbackGlassView];
        [self.fallbackGlassView setNeedsDisplay:YES];
    }
    if (self.wallpaperUnderlay) {
        [self.wallpaperUnderlay setNeedsDisplay:YES];
    }
}

- (void)applySplitThickness:(CGFloat)thickness {
    if (!self.sidebarItem || !self.splitController) return;
    CGFloat clamped = MAX(1.0, MIN(thickness, MAX(1.0, NSWidth(self.bounds) - 1.0)));
    self.sidebarItem.minimumThickness = clamped;
    self.sidebarItem.maximumThickness = clamped;
    if (self.splitController.splitView.subviews.count >= 2) {
        [self.splitController.splitView setPosition:clamped ofDividerAtIndex:0];
    }
    [self layoutSubtreeIfNeeded];
}

- (BOOL)glassView:(NSView *)glass matchesRect:(NSRect)targetRect floating:(BOOL)floating {
    if (!glass || glass.hidden || glass.alphaValue <= 0.01) return NO;
    NSRect actual = [self convertRect:glass.bounds fromView:glass];
    if (NSWidth(actual) <= 0 || NSHeight(actual) <= 0) return NO;
    const CGFloat tolerance = 3.0;
    if (fabs(NSMinX(actual) - NSMinX(targetRect)) > tolerance) return NO;
    if (fabs(NSMinY(actual) - NSMinY(targetRect)) > tolerance) return NO;
    if (fabs(NSWidth(actual) - NSWidth(targetRect)) > tolerance) return NO;
    if (fabs(NSHeight(actual) - NSHeight(targetRect)) > tolerance) return NO;
    if ([glass isKindOfClass:NSGlassEffectView.class]) {
        CGFloat actualRadius = ((NSGlassEffectView *)glass).cornerRadius;
        if (floating && actualRadius <= 0.5) return NO;
        if (!floating && actualRadius > 1.0) return NO;
    }
    return YES;
}

- (BOOL)trySyncSplitViewWithRect:(NSRect)localRect floating:(BOOL)floating {
    if (self.splitViewIncompatible || !self.window) return NO;
    if (NSWidth(self.bounds) < 100.0 || NSHeight(self.bounds) < 100.0) return NO;
    // Electron hidden-inset windows can host an aligned sidebar without
    // FullSizeContentView. Validate the actual AppKit geometry below.
    Class glassClass = NSClassFromString(@"NSGlassEffectView");
    if (!glassClass) {
        self.splitViewIncompatible = YES;
        return NO;
    }

    if (!self.splitController) {
        NSSplitViewController *splitVC = [[NSSplitViewController alloc] init];
        splitVC.splitView.vertical = YES;
        splitVC.splitView.dividerStyle = NSSplitViewDividerStyleThin;
        splitVC.view.wantsLayer = YES;
        splitVC.view.layer.backgroundColor = NSColor.clearColor.CGColor;
        splitVC.splitView.wantsLayer = YES;
        splitVC.splitView.layer.backgroundColor = NSColor.clearColor.CGColor;

        NSViewController *sidebarVC = [[NSViewController alloc] init];
        sidebarVC.view = [[JiranPassthroughView alloc] initWithFrame:NSMakeRect(0, 0, MAX(1.0, NSWidth(localRect)), MAX(1.0, NSHeight(self.bounds)))];
        NSSplitViewItem *sidebarItem = [NSSplitViewItem sidebarWithViewController:sidebarVC];
        sidebarItem.canCollapse = NO;
        sidebarItem.allowsFullHeightLayout = YES;
        sidebarItem.holdingPriority = NSLayoutPriorityDefaultHigh;

        NSViewController *contentVC = [[NSViewController alloc] init];
        JiranUnderlayPolicy policy = jiranSidebarUnderlayPolicy();
        if (policy != JiranUnderlayPolicyNone) {
            JiranWallpaperUnderlayView *contentBackdrop = [[JiranWallpaperUnderlayView alloc] initWithFrame:NSMakeRect(0, 0, MAX(1.0, NSWidth(self.bounds) - NSWidth(localRect)), MAX(1.0, NSHeight(self.bounds)))];
            contentBackdrop.material = jiranMaterialForUnderlayPolicy(policy);
            contentBackdrop.blendingMode = NSVisualEffectBlendingModeBehindWindow;
            contentBackdrop.state = NSVisualEffectStateFollowsWindowActiveState;
            contentVC.view = contentBackdrop;
        } else {
            contentVC.view = [[JiranPassthroughView alloc] initWithFrame:NSMakeRect(0, 0, MAX(1.0, NSWidth(self.bounds) - NSWidth(localRect)), MAX(1.0, NSHeight(self.bounds)))];
        }
        NSSplitViewItem *contentItem = [NSSplitViewItem splitViewItemWithViewController:contentVC];
        contentItem.allowsFullHeightLayout = YES;
        SEL safeAreaSel = NSSelectorFromString(@"setAutomaticallyAdjustsSafeAreaInsets:");
        if ([contentItem respondsToSelector:safeAreaSel]) {
            ((void (*)(id, SEL, BOOL))objc_msgSend)(contentItem, safeAreaSel, YES);
        }
        contentItem.holdingPriority = NSLayoutPriorityDefaultLow;

        [splitVC addSplitViewItem:sidebarItem];
        [splitVC addSplitViewItem:contentItem];

        splitVC.view.frame = self.bounds;
        splitVC.view.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
        [self addSubview:splitVC.view positioned:NSWindowAbove relativeTo:self.wallpaperUnderlay];
        self.splitController = splitVC;
        self.sidebarItem = sidebarItem;
    } else {
        self.splitController.view.frame = self.bounds;
    }

    CGFloat initialThickness = NSWidth(localRect);
    [self applySplitThickness:initialThickness];

    NSView *splitGlass = jiranFindGlassDescendant(self.splitController.view, glassClass);
    if (!splitGlass) {
        [self teardownSplitController];
        self.splitViewIncompatible = YES;
        return NO;
    }

    NSRect measured = [self convertRect:splitGlass.bounds fromView:splitGlass];
    CGFloat widthDelta = NSWidth(localRect) - NSWidth(measured);
    if (fabs(widthDelta) > 0.5 && fabs(widthDelta) <= 36.0) {
        [self applySplitThickness:initialThickness + widthDelta];
        splitGlass = jiranFindGlassDescendant(self.splitController.view, glassClass);
    }

    if (![self glassView:splitGlass matchesRect:localRect floating:floating]) {
        [self teardownSplitController];
        self.splitViewIncompatible = YES;
        return NO;
    }

    [self teardownFallbackGlass];
    self.splitGlassView = splitGlass;
    _jiranBackdropMode = JiranSidebarBackdropModeSplitView;
    splitGlass.appearance = nil;
    splitGlass.needsLayout = YES;
    [splitGlass layoutSubtreeIfNeeded];
    [splitGlass setNeedsDisplay:YES];
    return YES;
}

- (BOOL)syncFallbackGlassWithRect:(NSRect)localRect cornerRadius:(CGFloat)cornerRadius floating:(BOOL)floating {
    [self teardownSplitController];
    CGFloat clampedRadius = MIN(MAX(0.0, cornerRadius), MIN(NSWidth(localRect) * 0.5, NSHeight(localRect) * 0.5));
    BOOL createdNow = NO;
    if (!self.fallbackGlassView) {
        NSGlassEffectView *glass = [[NSGlassEffectView alloc] initWithFrame:localRect];
        glass.autoresizingMask = NSViewHeightSizable;
        glass.style = NSGlassEffectViewStyleRegular;
        glass.cornerRadius = clampedRadius;
        [self applyGlassTintForCurrentAppearance:glass];
        _jiranBackdropMode = JiranSidebarBackdropModeGlassPublic;
        [self addSubview:glass positioned:NSWindowAbove relativeTo:self.wallpaperUnderlay];
        self.fallbackGlassView = glass;
        createdNow = YES;
    }

    NSGlassEffectView *glass = self.fallbackGlassView;
    glass.frame = localRect;
    glass.cornerRadius = clampedRadius;
    [self applyGlassTintForCurrentAppearance:glass];

    if (createdNow) {
        glass.appearance = nil;
        glass.needsLayout = YES;
        [glass layoutSubtreeIfNeeded];
    }
    [glass setNeedsDisplay:YES];
    return YES;
}

- (BOOL)jiranSyncSidebar:(NSString *)payload {
    if (!payload.length) return NO;
    NSDictionary *data = [NSJSONSerialization JSONObjectWithData:[payload dataUsingEncoding:NSUTF8StringEncoding]
                                                         options:0 error:nil];
    if (![data isKindOfClass:NSDictionary.class]) return NO;
    NSNumber *xNum = data[@"x"];
    NSNumber *yNum = data[@"y"];
    NSNumber *wNum = data[@"width"];
    NSNumber *hNum = data[@"height"];
    NSNumber *rNum = data[@"radius"];
    if (![xNum isKindOfClass:NSNumber.class] || ![yNum isKindOfClass:NSNumber.class] ||
        ![wNum isKindOfClass:NSNumber.class] || ![hNum isKindOfClass:NSNumber.class] ||
        ![rNum isKindOfClass:NSNumber.class]) {
        return NO;
    }

    CGFloat width = wNum.doubleValue;
    CGFloat height = hNum.doubleValue;
    CGFloat radius = rNum.doubleValue;
    if (!isfinite(width) || !isfinite(height) || !isfinite(radius) || width <= 0 || height <= 0 || radius < 0) {
        return NO;
    }

    if (self.superview) {
        self.frame = self.superview.bounds;
    }
    NSRect superRect = NSMakeRect(xNum.doubleValue, yNum.doubleValue, width, height);
    NSRect localRect = self.superview ? [self convertRect:superRect fromView:self.superview] : superRect;
    BOOL floating = [data[@"floating"] isKindOfClass:NSNumber.class]
        ? [data[@"floating"] boolValue]
        : (radius > 0.0);

    [self syncWallpaperUnderlayWithRect:localRect cornerRadius:radius];

    if ([self trySyncSplitViewWithRect:localRect floating:floating]) {
        self.floating = floating;
        return YES;
    }
    BOOL synced = [self syncFallbackGlassWithRect:localRect cornerRadius:radius floating:floating];
    self.floating = floating;
    return synced;
}

- (void)jiranRefreshBackdrop {
    if (self.wallpaperUnderlay) {
        self.wallpaperUnderlay.appearance = nil;
        self.wallpaperUnderlay.needsLayout = YES;
        [self.wallpaperUnderlay layoutSubtreeIfNeeded];
        [self.wallpaperUnderlay setNeedsDisplay:YES];
    }
    if (_jiranBackdropMode == JiranSidebarBackdropModeSplitView) {
        self.splitController.view.appearance = nil;
        self.splitController.view.needsLayout = YES;
        [self.splitController.view layoutSubtreeIfNeeded];
        [self.splitController.view setNeedsDisplay:YES];
        if (self.splitGlassView) {
            self.splitGlassView.appearance = nil;
            self.splitGlassView.needsLayout = YES;
            [self.splitGlassView layoutSubtreeIfNeeded];
            [self.splitGlassView setNeedsDisplay:YES];
        }
        return;
    }
    if (self.fallbackGlassView) {
        self.fallbackGlassView.style = NSGlassEffectViewStyleRegular;
        [self applyGlassTintForCurrentAppearance:self.fallbackGlassView];
        self.fallbackGlassView.appearance = nil;
        self.fallbackGlassView.needsLayout = YES;
        [self.fallbackGlassView layoutSubtreeIfNeeded];
        [self.fallbackGlassView setNeedsDisplay:YES];
    }
}
@end
