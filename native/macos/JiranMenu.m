#import <AppKit/AppKit.h>
#import <QuartzCore/QuartzCore.h>

// The app theme can differ from the desktop. Resolve dynamic NSColors within
// each drawing appearance, without changing NSApp or a window's appearance.
static NSDictionary *JiranColors(NSAppearanceName name) {
    NSMutableDictionary *colors = [NSMutableDictionary dictionary];
    [[NSAppearance appearanceNamed:name] performAsCurrentDrawingAppearance:^{
        NSDictionary<NSString *, NSColor *> *roles = @{
            @"accent": NSColor.controlAccentColor, @"label": NSColor.labelColor,
            @"separator": NSColor.separatorColor, @"window": NSColor.windowBackgroundColor,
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
        NSDictionary *pair = @{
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
@property(nonatomic) BOOL split;
@property(nonatomic, weak) id target;
@property(nonatomic) SEL action;
@property(nonatomic) NSInteger actionIndex;
@property(nonatomic, strong) NSTextField *summary;
@property(nonatomic, strong) NSButton *startButton, *clearButton;
@property(nonatomic, strong) NSMutableArray<NSButton *> *chips;
@end

@implementation JiranCompareBar
- (void)jiranConfigureGlass:(NSGlassEffectView *)glass {
    // Regular protects text over the table. Separate the capsule from pale
    // rows with an exterior shadow, leaving the entire rim to AppKit.
    glass.style = self.split ? NSGlassEffectViewStyleRegular : NSGlassEffectViewStyleClear;
    glass.wantsLayer = YES;
    glass.layer.shadowColor = NSColor.blackColor.CGColor;
    glass.layer.shadowOpacity = self.split ? .16 : .15;
    glass.layer.shadowRadius = self.split ? 8 : 9;
    glass.layer.shadowOffset = CGSizeMake(0, -3);
}

// Quiet the scrolling rows directly behind the labels, leaving the rim clear.
- (void)drawRect:(NSRect)dirtyRect {
    if (self.split) return;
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
        button.bezelStyle = self.split ? NSBezelStylePush : NSBezelStyleGlass;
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
    self.split = [data[@"split"] boolValue];
    BOOL animateInsertion = self.split && self.summary && [data[@"animate"] boolValue]
        && !NSWorkspace.sharedWorkspace.accessibilityDisplayShouldReduceMotion;
    if (!self.summary) {
        self.summary = [NSTextField labelWithString:data[@"label"]];
        self.summary.font = self.split
            ? [NSFont monospacedDigitSystemFontOfSize:13 weight:NSFontWeightMedium]
            : [NSFont systemFontOfSize:13 weight:NSFontWeightMedium];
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
        if (self.split) self.clearButton.contentTintColor = NSColor.labelColor;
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
    CGFloat startHeight = self.split ? 32 : 30;
    CGFloat right = NSWidth(self.bounds) - (self.split ? round(mid - startHeight / 2) : 10);
    CGFloat startWidth = ceil(self.startButton.intrinsicContentSize.width) + 14;
    self.startButton.frame = NSMakeRect(right - startWidth, mid - startHeight / 2, startWidth, startHeight);
    right -= startWidth + 8;
    if (self.clearButton) {
        CGFloat width = ceil(self.clearButton.intrinsicContentSize.width) + 10;
        self.clearButton.frame = NSMakeRect(right - width, mid - 14, width, 28);
        right -= width + 8;
    }
    NSSize size = self.summary.intrinsicContentSize;
    self.summary.frame = NSMakeRect(self.split ? 18 : 16, round(mid - size.height / 2), ceil(size.width), size.height);
    CGFloat x = NSMaxX(self.summary.frame) + 10;
    NSInteger remaining = self.chips.count;
    // Reserve short names first so a long name gets the same space in
    // either selection order. Keep the buttons in their original order.
    CGFloat limit = CGFLOAT_MAX;
    if (self.split && remaining) {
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
        CGFloat share = self.split ? limit : floor((right - x + 6) / remaining) - 6;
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
