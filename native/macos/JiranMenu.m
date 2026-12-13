#import <AppKit/AppKit.h>
#import <QuartzCore/QuartzCore.h>
#import <objc/message.h>
#import <objc/runtime.h>

// Keep ABI-sensitive alignment and CoreAnimation transitions in compiled AppKit
// code rather than hardcoding architecture-varying enum values in JavaScript.
@implementation NSTextField (JiranPopoverLayout)
- (void)jiranAlignTrailing {
    self.alignment = NSTextAlignmentRight;
}
@end

@implementation NSView (JiranGlassTransition)
- (void)jiranApplyContinuousCorners {
    self.wantsLayer = YES;
    if (@available(macOS 10.15, *)) {
        self.layer.cornerCurve = kCACornerCurveContinuous;
    }
}

- (void)jiranSetAlignmentFrame:(NSRect)targetRect {
    NSRect aligned = targetRect;
    if ([self isKindOfClass:NSPopUpButton.class] || [self isKindOfClass:NSButton.class]) {
        NSSize intrinsic = self.intrinsicContentSize;
        NSEdgeInsets insets = self.alignmentRectInsets;
        if (intrinsic.height > 0 && intrinsic.height != NSViewNoIntrinsicMetric) {
            CGFloat intrinsicAlignedH = intrinsic.height - insets.top - insets.bottom;
            if (intrinsicAlignedH > 0 && fabs(intrinsicAlignedH - aligned.size.height) > 0.5) {
                aligned.origin.y += round((aligned.size.height - intrinsicAlignedH) * 0.5);
                aligned.size.height = intrinsicAlignedH;
            }
        }
        // Keep square circular icon button slots strictly square after adopting
        // AppKit's intrinsic bezel height so glass circles never squash.
        if (![self isKindOfClass:NSPopUpButton.class] &&
            fabs(targetRect.size.width - targetRect.size.height) <= 1.0 &&
            fabs(aligned.size.width - aligned.size.height) > 0.5) {
            CGFloat side = aligned.size.height;
            aligned.origin.x += round((aligned.size.width - side) * 0.5);
            aligned.size.width = side;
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
    // Clear lets AppKit refract live table glyphs along the capsule rim.
    glass.style = NSGlassEffectViewStyleClear;
    glass.wantsLayer = YES;
    glass.layer.shadowColor = NSColor.blackColor.CGColor;
    glass.layer.shadowOpacity = .15;
    glass.layer.shadowRadius = 9;
    glass.layer.shadowOffset = CGSizeMake(0, -3);
}

// Quiet the scrolling rows directly behind the labels, leaving the rim clear.
- (void)drawRect:(NSRect)dirtyRect {
    NSColor *base = NSColor.windowBackgroundColor;
    NSColor *edge = [base colorWithAlphaComponent:0];
    NSColor *center = [base colorWithAlphaComponent:.62];
    NSGradient *shade = [[NSGradient alloc] initWithColorsAndLocations:
        edge, .08, center, .38, center, .62, edge, .92, nil];
    [shade drawInRect:self.bounds angle:90];
}

- (void)activate:(NSButton *)sender {
    self.actionIndex = sender.tag;
    [NSApp sendAction:self.action to:self.target from:self];
}

- (NSButton *)button:(NSString *)title index:(NSInteger)index {
    NSButton *button = [NSButton buttonWithTitle:title target:self action:@selector(activate:)];
    button.tag = index;
    if (@available(macOS 26.0, *)) {
        button.bezelStyle = (NSBezelStyle)16; // NSBezelStyleGlass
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
    self.summary = [NSTextField labelWithString:data[@"label"]];
    self.summary.font = [NSFont systemFontOfSize:13 weight:NSFontWeightMedium];
    [self addSubview:self.summary];
    self.chips = [NSMutableArray array];
    for (NSString *model in models) {
        NSButton *chip = [self button:model index:2 + self.chips.count];
        chip.image = [NSImage imageWithSystemSymbolName:@"xmark" accessibilityDescription:nil];
        chip.imagePosition = NSImageTrailing;
        chip.imageScaling = NSImageScaleProportionallyDown;
        chip.font = [NSFont systemFontOfSize:12];
        chip.toolTip = [NSString stringWithFormat:@"%@ %@", data[@"remove"], model];
        chip.accessibilityLabel = chip.toolTip;
        [self.chips addObject:chip];
    }
    if (models.count) {
        self.clearButton = [self button:data[@"clear"] index:1];
        self.clearButton.bordered = NO;
    }
    self.startButton = [self button:data[@"start"] index:0];
    self.startButton.enabled = models.count >= 2;
    if (self.startButton.enabled) self.startButton.bezelColor = NSColor.controlAccentColor;
    self.needsLayout = YES;
    return YES;
}

- (void)layout {
    [super layout];
    if (!self.startButton) return;
    CGFloat mid = NSMidY(self.bounds);
    CGFloat right = NSWidth(self.bounds) - 10;
    CGFloat startWidth = ceil(self.startButton.intrinsicContentSize.width) + 14;
    self.startButton.frame = NSMakeRect(right - startWidth, mid - 15, startWidth, 30);
    right -= startWidth + 8;
    if (self.clearButton) {
        CGFloat width = ceil(self.clearButton.intrinsicContentSize.width) + 10;
        self.clearButton.frame = NSMakeRect(right - width, mid - 14, width, 28);
        right -= width + 8;
    }
    NSSize size = self.summary.intrinsicContentSize;
    self.summary.frame = NSMakeRect(16, round(mid - size.height / 2), ceil(size.width), size.height);
    CGFloat x = NSMaxX(self.summary.frame) + 10;
    NSInteger remaining = self.chips.count;
    for (NSButton *chip in self.chips) {
        CGFloat share = floor((right - x + 6) / remaining) - 6;
        CGFloat width = MAX(0, MIN(share, ceil(chip.intrinsicContentSize.width) + 10));
        chip.frame = NSMakeRect(x, mid - 13, width, 26);
        x += width + 6;
        remaining--;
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
    if (!raw.length) return JiranUnderlayPolicyWindowBackground;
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
    JiranSidebarBackdropModeGlassVariant = 2,
    JiranSidebarBackdropModeGlassPublic = 3,
};

// Probes NSGlassEffectView's internal sidebar material selector with strict
// runtime argument-type verification so an unexpected ABI or removed SPI never
// crashes and cleanly falls back to public NSGlassEffectViewStyleRegular.
static BOOL jiranApplyGlassVariant(NSView *glass, NSInteger variant) {
    static const char *const selectors[] = { "set_variant:", "_setVariant:", "setVariant:" };
    for (size_t i = 0; i < sizeof(selectors) / sizeof(selectors[0]); i++) {
        SEL sel = sel_registerName(selectors[i]);
        if (![glass respondsToSelector:sel]) continue;
        Method method = class_getInstanceMethod(glass.class, sel);
        if (!method || method_getNumberOfArguments(method) != 3) continue;
        char retType[8] = {0};
        method_getReturnType(method, retType, sizeof(retType));
        if (retType[0] != 'v') continue;
        char argType[8] = {0};
        method_getArgumentType(method, 2, argType, sizeof(argType));
        if (argType[0] == 'q' || argType[0] == 'Q' || argType[0] == 'i' ||
            argType[0] == 'I' || argType[0] == 'l' || argType[0] == 'L') {
            ((void (*)(id, SEL, NSInteger))objc_msgSend)(glass, sel, variant);
            return YES;
        }
    }
    return NO;
}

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
// - Underlay: official NSVisualEffectView (NSVisualEffectMaterialWindowBackground)
//   providing macOS Desktop/Wallpaper Tinting beneath the glass platter so the
//   sidebar samples desktop wallpaper atmosphere without punching through to
//   underlying app windows (matching Apple Notes / System Settings).
// - Path A (preferred): public AppKit NSSplitViewController + sidebar
//   NSSplitViewItem, accepted only after verifying at runtime that AppKit
//   attaches a live glass platter whose geometry aligns with the renderer slot.
// - Path B1 (fallback): NSGlassEffectView tuned with Sidebar (16) for floating
//   macOS 26 sidebars or AbuttedSidebar (17) for edge-to-edge macOS 27 sidebars.
// - Path B2 (public fallback): public NSGlassEffectViewStyleRegular (0) paired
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
@property(nonatomic) BOOL hasAppliedFallbackVariant;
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
    self.hasAppliedFallbackVariant = NO;
}

- (void)applyGlassTintForCurrentAppearance:(NSGlassEffectView *)glass {
    if (!glass) return;
    if (jiranIsDarkAppearance(self)) {
        glass.tintColor = nil;
    } else {
        // Lift Light Mode's wallpaper-tinted windowBackground underlay gently
        // above #f5f5f7 so the floating glass platter matches System Settings
        // and Notes while preserving subtle desktop tinting.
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
    if ((self.window.styleMask & NSWindowStyleMaskFullSizeContentView) == 0) {
        self.splitViewIncompatible = YES;
        return NO;
    }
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

    CGFloat initialThickness = floating
        ? (NSMaxX(localRect) + NSMinX(localRect))
        : NSMaxX(localRect);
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
    NSInteger variant = floating ? 16 : 17;
    BOOL createdNow = NO;
    if (!self.fallbackGlassView) {
        NSGlassEffectView *glass = [[NSGlassEffectView alloc] initWithFrame:localRect];
        glass.autoresizingMask = NSViewHeightSizable;
        glass.style = NSGlassEffectViewStyleRegular;
        glass.cornerRadius = clampedRadius;
        [self applyGlassTintForCurrentAppearance:glass];
        // AppKit internal Liquid Glass variants: 16 = floating Sidebar (macOS 26),
        // 17 = edge-to-edge AbuttedSidebar (macOS 27). Configure before inserting
        // and leave NSGlassEffectView's private backing layer untouched so AppKit
        // owns backdrop lensing on cold start.
        BOOL appliedVariant = jiranApplyGlassVariant(glass, variant);
        self.hasAppliedFallbackVariant = YES;
        _jiranBackdropMode = appliedVariant
            ? JiranSidebarBackdropModeGlassVariant
            : JiranSidebarBackdropModeGlassPublic;
        [self addSubview:glass positioned:NSWindowAbove relativeTo:self.wallpaperUnderlay];
        self.fallbackGlassView = glass;
        createdNow = YES;
    }

    NSGlassEffectView *glass = self.fallbackGlassView;
    glass.frame = localRect;
    glass.cornerRadius = clampedRadius;
    [self applyGlassTintForCurrentAppearance:glass];

    if (!createdNow && (!self.hasAppliedFallbackVariant || self.floating != floating)) {
        glass.style = NSGlassEffectViewStyleRegular;
        BOOL appliedVariant = jiranApplyGlassVariant(glass, variant);
        self.hasAppliedFallbackVariant = YES;
        _jiranBackdropMode = appliedVariant
            ? JiranSidebarBackdropModeGlassVariant
            : JiranSidebarBackdropModeGlassPublic;
    }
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
        if (_jiranBackdropMode == JiranSidebarBackdropModeGlassVariant) {
            if (!jiranApplyGlassVariant(self.fallbackGlassView, self.floating ? 16 : 17)) {
                _jiranBackdropMode = JiranSidebarBackdropModeGlassPublic;
            }
        }
        self.fallbackGlassView.appearance = nil;
        self.fallbackGlassView.needsLayout = YES;
        [self.fallbackGlassView layoutSubtreeIfNeeded];
        [self.fallbackGlassView setNeedsDisplay:YES];
    }
}
@end
