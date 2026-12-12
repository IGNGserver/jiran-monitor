#import <AppKit/AppKit.h>
#import <QuartzCore/QuartzCore.h>
#import <CoreImage/CoreImage.h>

// AppKit retains the real NSMenuItems for tracking, scrolling, keyboard
// navigation and accessibility. The presentation layer receives no events.
@interface JiranMenu : NSObject <CALayerDelegate>
@property(nonatomic, strong) NSMenu *menu;
@property(nonatomic, strong) NSFont *originalFont;
@property(nonatomic) CGFloat minimumWidth;
@property(nonatomic, strong) CALayer *rows, *clip;
@property(nonatomic, strong) CALayer *original;
@property(nonatomic, weak) NSView *glass;
@property(nonatomic, strong) NSTimer *timer;
@property(nonatomic, weak) NSMenuItem *active;
@property(nonatomic) NSInteger count;
@property(nonatomic) CGFloat firstY;
@property(nonatomic) BOOL dark;
@property(nonatomic) CFRunLoopObserverRef guard;
@property(nonatomic, weak) NSView *veiled;
@property(nonatomic) CFTimeInterval veiledAt;
@end

static NSView *menuGlass(void) {
    Class glassClass = NSClassFromString(@"NSGlassEffectView");
    if (!glassClass) return nil;
    for (NSWindow *win in NSApp.windows) {
        if (win.level != NSPopUpMenuWindowLevel || !win.isVisible
            || win.parentWindow.level != NSPopUpMenuWindowLevel) continue;
        if ([win.contentView isKindOfClass:glassClass]) return win.contentView;
    }
    return nil;
}

// A displacement field normal to the rounded rim. The center is optically
// flat. Only the light passing through the shoulder of the lens bends.
static CIFilter *rimLens(CGSize size, CGFloat scale) {
    NSInteger w = lround(size.width * scale), h = lround(size.height * scale);
    CGFloat radius = MIN(w, h) * .5, depth = MIN(radius, 24 * scale);
    NSMutableData *map = [NSMutableData dataWithLength:w*h*2*sizeof(float)];
    float *p = map.mutableBytes;
    for (NSInteger j = 0; j < h; j++) {
        CGFloat y = j + .5 - h*.5;
        CGFloat dy = MAX(0, fabs(y) - h*.5 + radius);
        for (NSInteger i = 0; i < w; i++) {
            CGFloat x = i + .5 - w*.5;
            CGFloat dx = MAX(0, fabs(x) - w*.5 + radius);
            CGFloat length = sqrt(dx*dx + dy*dy);
            CGFloat t = MIN(1, MAX(0, 1 - (radius-length)/depth));
            CGFloat bend = .5 * t*t / MAX(1, length);
            *p++ = .5 - copysign(dx*bend, x);
            *p++ = .5 - copysign(dy*bend, y);
        }
    }
    CIImage *field = [CIImage imageWithBitmapData:map bytesPerRow:w*2*sizeof(float)
        size:CGSizeMake(w,h) format:kCIFormatRGf colorSpace:nil];
    CIFilter *filter = [CIFilter filterWithName:@"CIDisplacementDistortion"];
    filter.name = @"jiranLens";
    [filter setValue:field forKey:@"inputDisplacementImage"];
    [filter setValue:@0 forKey:kCIInputScaleKey];
    return filter;
}

@implementation JiranMenu
- (void)begin:(NSNotification *)note {
    NSMenu *menu = note.object;
    if ([menu isKindOfClass:NSMenu.class] && menu.numberOfItems == self.count) [self prepare:menu];
}

- (void)prepare:(NSMenu *)menu {
    if (!menu || self.menu || !menu.numberOfItems) return;
    for (NSMenuItem *item in menu.itemArray) {
        if (item.view || item.image || item.submenu || item.separatorItem) return;
    }
    self.menu = menu;
    self.minimumWidth = menu.minimumWidth;
    // Size the tracking rows through the menu alone. NSPopUpButton draws
    // its selected item as the button title, so even a transparent item
    // image changes the title inset until tracking ends. Keep our painted
    // labels at the system menu size independently of the hit rectangles.
    self.originalFont = menu.font;
    menu.font = [NSFont menuFontOfSize:19];
    CGFloat width = 168;
    NSDictionary *font = @{NSFontAttributeName: [NSFont menuFontOfSize:0]};
    for (NSMenuItem *item in menu.itemArray) {
        width = MAX(width, ceil([item.title sizeWithAttributes:font].width) + 48);
    }
    menu.minimumWidth = MAX(self.minimumWidth, MIN(520, width));
    [self guardFirstFrame];
}

// AppKit can commit one full-size frame of the native menu before the
// motion is scheduled. Run right before CA's commit (order 2000000) to
// veil the glass, and give it back as soon as the rows attach.
- (void)guardFirstFrame {
    if (self.guard) return;
    __weak JiranMenu *weakSelf = self;
    CFRunLoopObserverRef guard = CFRunLoopObserverCreateWithHandler(NULL,
        kCFRunLoopBeforeWaiting | kCFRunLoopAfterWaiting, YES, 1999999,
        ^(CFRunLoopObserverRef observer, CFRunLoopActivity activity) {
            JiranMenu *me = weakSelf;
            if (!me || me.rows) { [me dropGuard]; return; }
            if (!me.veiled) {
                NSView *glass = menuGlass();
                if (!glass.layer) return;
                me.veiled = glass;
                me.veiledAt = CACurrentMediaTime();
                [CATransaction begin];
                [CATransaction setDisableActions:YES];
                glass.layer.opacity = 0;
                [CATransaction commit];
            } else if (CACurrentMediaTime() - me.veiledAt > .12) {
                [me unveil];
                [me dropGuard];
            }
        });
    CFRunLoopAddObserver(CFRunLoopGetMain(), guard, kCFRunLoopCommonModes);
    CFRunLoopAddObserver(CFRunLoopGetMain(), guard, (__bridge CFStringRef)NSEventTrackingRunLoopMode);
    self.guard = guard;
}

- (void)dropGuard {
    if (!self.guard) return;
    CFRunLoopObserverInvalidate(self.guard);
    CFRelease(self.guard);
    self.guard = NULL;
}

- (void)unveil {
    NSView *glass = self.veiled;
    self.veiled = nil;
    if (!glass.layer) return;
    [CATransaction begin];
    [CATransaction setDisableActions:YES];
    glass.layer.opacity = 1;
    [CATransaction commit];
}

- (void)refresh {
    NSMenuItem *active = self.menu.highlightedItem;
    CGFloat y = self.menu.itemArray.firstObject.accessibilityFrame.origin.y;
    if (active == self.active && y == self.firstY) return;
    self.active = active;
    self.firstY = y;
    [self.rows setNeedsDisplay];
}

- (void)drawLayer:(CALayer *)layer inContext:(CGContextRef)ctx {
    NSView *glass = self.glass;
    if (!glass.window) return;
    [NSGraphicsContext saveGraphicsState];
    NSGraphicsContext.currentContext = [NSGraphicsContext graphicsContextWithCGContext:ctx flipped:NO];
    NSRect frame = [glass.window convertRectToScreen:[glass convertRect:glass.bounds toView:nil]];
    NSFont *font = [NSFont menuFontOfSize:0];
    NSMutableParagraphStyle *style = [[NSMutableParagraphStyle alloc] init];
    style.lineBreakMode = NSLineBreakByTruncatingTail;
    for (NSMenuItem *item in self.menu.itemArray) {
        NSRect rect = item.accessibilityFrame;
        CGFloat y = NSMidY(rect) - NSMinY(frame);
        if (y < 0 || y > NSHeight(frame) || NSIsEmptyRect(rect)) continue;
        CGFloat mid = MAX(18, MIN(NSHeight(frame)-18, y));
        if (item == self.active && item.enabled) {
            NSRect pill = NSMakeRect(6, mid-12, NSWidth(frame)-12, 24);
            [[NSColor colorWithWhite:self.dark ? 1 : 0 alpha:self.dark ? .15 : .075] setFill];
            [[NSBezierPath bezierPathWithRoundedRect:pill xRadius:12 yRadius:12] fill];
        }
        NSColor *ink = [NSColor colorWithWhite:self.dark ? 1 : 0 alpha:item.enabled ? .94 : .4];
        NSDictionary *attrs = @{NSFontAttributeName:font, NSForegroundColorAttributeName:ink,
                                 NSParagraphStyleAttributeName:style};
        CGFloat textY = round(mid - [item.title sizeWithAttributes:attrs].height/2);
        [item.title drawInRect:NSMakeRect(22, textY, NSWidth(frame)-34, 18) withAttributes:attrs];
        if (item.state == NSControlStateValueOn) {
            NSBezierPath *tick = [NSBezierPath bezierPath];
            [tick moveToPoint:NSMakePoint(10, mid)];
            [tick lineToPoint:NSMakePoint(13, mid-3.2)];
            [tick lineToPoint:NSMakePoint(17, mid+3.2)];
            tick.lineWidth = 1.6;
            tick.lineCapStyle = NSLineCapStyleRound;
            tick.lineJoinStyle = NSLineJoinStyleRound;
            [ink setStroke];
            [tick stroke];
        }
    }
    [NSGraphicsContext restoreGraphicsState];
}

- (CALayer *)attach:(NSView *)glass content:(CALayer *)content {
    NSRect first = self.menu.itemArray.firstObject.accessibilityFrame;
    if (!glass.window || !content || NSIsEmptyRect(first) || self.rows) return nil;
    self.glass = glass;
    self.dark = [[glass.effectiveAppearance bestMatchFromAppearancesWithNames:
        @[NSAppearanceNameAqua, NSAppearanceNameDarkAqua]] isEqual:NSAppearanceNameDarkAqua];
    CALayer *rows = [CALayer layer];
    rows.frame = glass.bounds;
    rows.contentsScale = glass.window.backingScaleFactor;
    rows.delegate = self;
    CALayer *clip = [CALayer layer];
    clip.frame = glass.bounds;
    clip.masksToBounds = YES;
    clip.cornerCurve = kCACornerCurveContinuous;
    clip.cornerRadius = 18;
    clip.contentsScale = rows.contentsScale;
    self.clip = clip;
    [clip addSublayer:rows];
    if (glass.bounds.size.width <= 520 && glass.bounds.size.height <= 440) {
        // Bend first, then defocus, so the rim and the type settle together.
        NSMutableArray *filters = [NSMutableArray array];
        CIFilter *lens = rimLens(glass.bounds.size, 1);
        if (lens) [filters addObject:lens];
        CIFilter *focus = [CIFilter filterWithName:@"CIGaussianBlur"];
        if (focus) {
            focus.name = @"jiranFocus";
            [focus setValue:@0 forKey:kCIInputRadiusKey];
            [filters addObject:focus];
        }
        if (filters.count) clip.filters = filters;
    }
    self.rows = rows;
    self.original = content;
    [CATransaction begin];
    [CATransaction setDisableActions:YES];
    [glass.layer addSublayer:clip];
    if (glass == self.veiled) glass.layer.opacity = 1;
    self.veiled = nil;
    [self refresh];
    [rows display];
    content.hidden = YES;
    [CATransaction commit];
    __weak JiranMenu *weakSelf = self;
    self.timer = [NSTimer timerWithTimeInterval:1.0/60 repeats:YES block:^(NSTimer *timer) {
        [weakSelf refresh];
    }];
    [NSRunLoop.mainRunLoop addTimer:self.timer forMode:NSEventTrackingRunLoopMode];
    [self dropGuard];
    return rows;
}

- (void)finish {
    [NSNotificationCenter.defaultCenter removeObserver:self];
    [self dropGuard];
    [self unveil];
    [self.timer invalidate];
    [CATransaction begin];
    [CATransaction setDisableActions:YES];
    self.original.hidden = NO;
    [self.clip removeFromSuperlayer];
    self.rows.delegate = nil;
    [CATransaction commit];
    self.menu.font = self.originalFont;
    self.menu.minimumWidth = self.minimumWidth;
}
@end

void *JiranBeginMenu(NSMenu *menu, int count) {
    JiranMenu *session = [JiranMenu new];
    if (menu) [session prepare:menu];
    else {
        session.count = count;
        [NSNotificationCenter.defaultCenter addObserver:session selector:@selector(begin:)
            name:NSMenuDidBeginTrackingNotification object:nil];
    }
    return (__bridge_retained void *)session;
}

CALayer *JiranAttachMenu(JiranMenu *session, NSView *glass, CALayer *content) {
    return [session attach:glass content:content];
}

void JiranEndMenu(void *handle) {
    JiranMenu *session = (__bridge_transfer JiranMenu *)handle;
    [session finish];
}

// The Tabs control still owns the labels, hit testing, tracking, selection
// and accessibility. The lens only exists during a change of selection.
API_AVAILABLE(macos(26.0))
@interface JiranSegmentLens : NSGlassEffectView
@end
@implementation JiranSegmentLens
- (NSView *)hitTest:(NSPoint)point { return nil; }
- (BOOL)isAccessibilityElement { return NO; }
@end

API_AVAILABLE(macos(26.0))
@interface JiranSegments : NSSegmentedControl
@property(nonatomic, weak) NSGlassEffectView *track;
@property(nonatomic, strong) JiranSegmentLens *lens;
@property(nonatomic) NSInteger lastSegment;
@property(nonatomic) BOOL motionEnabled;
@end

@implementation JiranSegments
- (void)jiranConfigureGlass:(NSGlassEffectView *)glass {
    self.track = glass;
    glass.style = NSGlassEffectViewStyleRegular;
    self.segmentDistribution = NSSegmentDistributionFillEqually;
    self.lastSegment = -1;
}

- (void)removeLens {
    [self.lens removeFromSuperview];
    self.lens = nil;
}

- (void)viewWillMoveToWindow:(NSWindow *)window {
    if (window != self.window) [self removeLens];
    [super viewWillMoveToWindow:window];
}

// Also called by the renderer for arrow keys and programmatic tab changes.
// No minimum press time: a trackpad tap gets the same lift as a key press.
- (void)jiranShowSelection:(NSInteger)index {
    NSInteger from = self.lastSegment;
    self.lastSegment = index;
    NSWorkspace *workspace = NSWorkspace.sharedWorkspace;
    NSView *host = self.track.superview;
    if (!self.motionEnabled || workspace.accessibilityDisplayShouldReduceMotion ||
        workspace.accessibilityDisplayShouldIncreaseContrast || workspace.accessibilityDisplayShouldReduceTransparency ||
        !host || from < 0 || index < 0 || self.segmentCount < 2) {
        [self removeLens];
        return;
    }
    if (from == index) return;
    NSRect track = self.track.frame;
    CGFloat stride = (NSWidth(track) - 4) / self.segmentCount;
    CGFloat h = NSHeight(track) - 10, w = stride - 5;
    if (w < 12 || h < 8) return;
    if (self.userInterfaceLayoutDirection == NSUserInterfaceLayoutDirectionRightToLeft) {
        from = self.segmentCount - 1 - from;
        index = self.segmentCount - 1 - index;
    }

    // Place the transient glass above the bezel so the raised rim isn't
    // clipped by the track. Retarget from the visible state on rapid taps.
    NSRect frame = NSMakeRect(NSMinX(track) + 4.5, NSMidY(track) - h / 2, w, h);
    CATransform3D start = CATransform3DMakeTranslation(from * stride, 0, 0);
    if (self.lens.layer.presentationLayer && NSEqualRects(frame, self.lens.frame)) {
        start = self.lens.layer.presentationLayer.transform;
    }
    [self removeLens];
    JiranSegmentLens *lens = [[JiranSegmentLens alloc] initWithFrame:frame];
    self.lens = lens;
    lens.style = NSGlassEffectViewStyleClear;
    lens.cornerRadius = h / 2;
    lens.wantsLayer = YES;
    lens.layer.shadowOpacity = .17;
    lens.layer.shadowRadius = 4;
    lens.layer.shadowOffset = CGSizeMake(0, -2);
    [host addSubview:lens positioned:NSWindowAbove relativeTo:self.track];

    CGPoint pivot = lens.layer.anchorPoint;
    CGFloat dx = (index - from) * stride;
    CGFloat x0 = start.m41 - (.5 - pivot.x) * w * (1 - start.m11);
    CGFloat x1 = index * stride;
    NSValue *(^pose)(CGFloat, CGFloat, CGFloat) = ^(CGFloat x, CGFloat sx, CGFloat sy) {
        CGAffineTransform matrix = CGAffineTransformMake(sx, 0, 0, sy,
            x + (.5 - pivot.x) * w * (1 - sx), (.5 - pivot.y) * h * (1 - sy));
        return [NSValue valueWithCATransform3D:CATransform3DMakeAffineTransform(matrix)];
    };
    CAKeyframeAnimation *flight = [CAKeyframeAnimation animationWithKeyPath:@"transform"];
    flight.values = @[[NSValue valueWithCATransform3D:start],
        pose(x0 + (x1 - x0) * .08, 1.17, 1.34),
        pose(x0 + (x1 - x0) * .54, 1.32, 1.38),
        pose(x1 + copysign(2.0, dx), 1.12, 1.24),
        pose(x1, .98, .97), pose(x1, 1, 1)];
    flight.keyTimes = @[@0, @.19, @.43, @.71, @.9, @1];
    flight.calculationMode = kCAAnimationCubic;
    CAKeyframeAnimation *fade = [CAKeyframeAnimation animationWithKeyPath:@"opacity"];
    fade.values = @[@.55, @1, @1, @0];
    fade.keyTimes = @[@0, @.12, @.75, @1];
    CAAnimationGroup *group = [CAAnimationGroup animation];
    flight.duration = fade.duration = group.duration = .4;
    group.animations = @[flight, fade];
    __weak JiranSegments *weakSelf = self;
    [CATransaction begin];
    [CATransaction setDisableActions:YES];
    [CATransaction setCompletionBlock:^{
        if (weakSelf.lens == lens) [weakSelf removeLens];
    }];
    lens.layer.opacity = 0;
    [lens.layer addAnimation:group forKey:@"jiran.segment.selection"];
    [CATransaction commit];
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

- (BOOL)sendAction:(SEL)action to:(id)target {
    [self jiranShowSelection:self.selectedSegment];
    return [super sendAction:action to:target];
}
@end

// Keep NSSwitch as the actual responder, including its VoiceOver action,
// keyboard handling and click/drag thresholds. A separate glass thumb rides
// over the track, so the system's opaque knob never covers the lens.
API_AVAILABLE(macos(26.0))
@interface JiranSwitchFace : NSView
@property(nonatomic, strong) NSGlassEffectView *thumb;
@property(nonatomic) CGFloat progress;
@property(nonatomic) BOOL pressed;
@end

@implementation JiranSwitchFace
- (NSView *)hitTest:(NSPoint)point { return nil; }

- (instancetype)initWithFrame:(NSRect)frame {
    if (!(self = [super initWithFrame:frame])) return nil;
    self.wantsLayer = YES;
    self.layer.cornerCurve = kCACornerCurveContinuous;
    _thumb = [[NSGlassEffectView alloc] initWithFrame:NSZeroRect];
    _thumb.style = NSGlassEffectViewStyleClear;
    _thumb.tintColor = [NSColor.whiteColor colorWithAlphaComponent:.42];
    _thumb.wantsLayer = YES;
    _thumb.layer.shadowOpacity = .24;
    _thumb.layer.shadowRadius = 1.5;
    _thumb.layer.shadowOffset = CGSizeMake(0, -1);
    _thumb.layer.borderWidth = .75;
    _thumb.layer.borderColor = [NSColor.whiteColor colorWithAlphaComponent:.83].CGColor;
    [self addSubview:_thumb];
    return self;
}

- (void)positionThumb:(CGFloat)fraction pressed:(BOOL)pressed animate:(BOOL)animate {
    _progress = fraction;
    _pressed = pressed;
    CGFloat h = NSHeight(self.bounds);
    CGFloat inset = pressed ? 0 : 1.5;
    CGFloat width = MIN(NSWidth(self.bounds), h * (pressed ? 1.45 : 1.22));
    CGFloat offset = self.userInterfaceLayoutDirection == NSUserInterfaceLayoutDirectionRightToLeft
        ? 1 - fraction : fraction;
    NSRect frame = NSMakeRect(inset + offset * (NSWidth(self.bounds) - width - 2 * inset),
                              inset, width, h - 2 * inset);
    self.layer.cornerRadius = h * .5;
    self.thumb.cornerRadius = NSHeight(frame) * .5;
    self.thumb.layer.cornerRadius = self.thumb.cornerRadius;
    NSColor *off = [NSColor colorWithWhite:.62 alpha:1];
    NSColor *track = [off blendedColorWithFraction:fraction ofColor:NSColor.controlAccentColor];
    [CATransaction begin];
    [CATransaction setDisableActions:!animate];
    [CATransaction setAnimationDuration:.18];
    self.layer.backgroundColor = track.CGColor;
    [CATransaction commit];
    if (animate) {
        [NSAnimationContext runAnimationGroup:^(NSAnimationContext *context) {
            context.duration = .2;
            context.timingFunction = [CAMediaTimingFunction functionWithControlPoints:.2 :.85 :.3 :1];
            self.thumb.animator.frame = frame;
        } completionHandler:nil];
    } else self.thumb.frame = frame;
}

- (void)layout {
    [super layout];
    [self positionThumb:self.progress pressed:self.pressed animate:NO];
}
@end

API_AVAILABLE(macos(26.0))
@interface JiranGlassSwitch : NSSwitch
@property(nonatomic, weak) JiranSwitchFace *face;
@property(nonatomic) BOOL motionEnabled, trackingThumb;
@end

@implementation JiranGlassSwitch
- (NSView *)jiranPresentation {
    NSView *host = [[NSView alloc] initWithFrame:self.bounds];
    self.frame = host.bounds;
    self.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    [host addSubview:self];
    JiranSwitchFace *face = [[JiranSwitchFace alloc] initWithFrame:host.bounds];
    face.autoresizingMask = self.autoresizingMask;
    [host addSubview:face];
    self.face = face;
    return host;
}

- (BOOL)usesMotion {
    return self.motionEnabled && !NSWorkspace.sharedWorkspace.accessibilityDisplayShouldReduceMotion;
}

- (void)settleThumb {
    [self.face positionThumb:self.state == NSControlStateValueOn ? 1 : 0 pressed:NO animate:self.usesMotion];
}

- (void)setState:(NSControlStateValue)state {
    [super setState:state];
    if (!self.trackingThumb) [self settleThumb];
}

- (BOOL)sendAction:(SEL)action to:(id)target {
    if (!self.trackingThumb) [self settleThumb];
    return [super sendAction:action to:target];
}

- (void)mouseDown:(NSEvent *)event {
    if (!self.enabled || !self.usesMotion) { [super mouseDown:event]; return; }
    self.trackingThumb = YES;
    CGFloat initial = self.state == NSControlStateValueOn ? 1 : 0;
    [self.face positionThumb:initial pressed:YES animate:YES];
    CGFloat start = event.locationInWindow.x;
    CGFloat distance = MAX(1, NSWidth(self.bounds) - NSHeight(self.bounds));
    CGFloat direction = self.userInterfaceLayoutDirection == NSUserInterfaceLayoutDirectionRightToLeft ? -1 : 1;
    id monitor = [NSEvent addLocalMonitorForEventsMatchingMask:NSEventMaskLeftMouseDragged handler:^NSEvent *(NSEvent *drag) {
        CGFloat fraction = initial + direction * (drag.locationInWindow.x - start) / distance;
        [self.face positionThumb:MAX(0, MIN(1, fraction)) pressed:YES animate:NO];
        return drag;
    }];
    @try { [super mouseDown:event]; }
    @finally {
        [NSEvent removeMonitor:monitor];
        self.trackingThumb = NO;
        [self settleThumb];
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
    button.bezelStyle = NSBezelStyleFlexiblePush;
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
    self.startButton.frame = NSMakeRect(right - startWidth, mid - 18, startWidth, 36);
    right -= startWidth + 8;
    if (self.clearButton) {
        CGFloat width = ceil(self.clearButton.intrinsicContentSize.width) + 10;
        self.clearButton.frame = NSMakeRect(right - width, mid - 16, width, 32);
        right -= width + 8;
    }
    NSSize size = self.summary.intrinsicContentSize;
    self.summary.frame = NSMakeRect(18, round(mid - size.height / 2), ceil(size.width), size.height);
    CGFloat x = NSMaxX(self.summary.frame) + 10;
    NSInteger remaining = self.chips.count;
    for (NSButton *chip in self.chips) {
        CGFloat share = floor((right - x + 6) / remaining) - 6;
        CGFloat width = MAX(0, MIN(share, ceil(chip.intrinsicContentSize.width) + 10));
        chip.frame = NSMakeRect(x, mid - 15, width, 30);
        x += width + 6;
        remaining--;
    }
}
@end

// Filters leave the main toolbar active on click. The date editor needs
// a key panel so typing immediately edits the first date field.
@interface JiranGlassPanel : NSPanel
@end
@implementation JiranGlassPanel
- (BOOL)canBecomeKeyWindow { return YES; }
@end

@interface JiranGlassPopover : NSObject
@property(nonatomic, strong) NSViewController *contentViewController;
@property(nonatomic, strong) JiranGlassPanel *panel;
@property(nonatomic, strong) NSView *surface;
@property(nonatomic, strong) id monitor;
@property(nonatomic) BOOL animates, closing, dateEditor;
@property(nonatomic) NSPoint restingOrigin;
@end

@implementation JiranGlassPopover
- (BOOL)isShown { return self.panel.visible; }

- (void)setCalendarOpen:(BOOL)open {
    if (!self.isShown || self.closing) return;
    NSPoint origin = self.restingOrigin;
    NSRect owner = self.panel.parentWindow.frame;
    origin.x += owner.origin.x;
    origin.y += owner.origin.y;
    if (open) {
        // The date editor is 358pt wide and anchored at the same trailing
        // edge. Reserve space for its padding and shadow.
        NSRect screen = self.panel.screen.visibleFrame;
        CGFloat left = origin.x - 396;
        if (left + NSMinX(self.surface.frame) >= NSMinX(screen)) origin.x = left;
        else origin.y = MAX(origin.y - 200, NSMinY(screen) - NSMinY(self.surface.frame));
    }
    [self.panel setFrameOrigin:origin];
}

- (void)clearLens {
    CALayer *layer = self.contentViewController.view.layer;
    if (layer.filters.count == 1 && [[layer.filters.firstObject name] isEqualToString:@"jiranLens"]) {
        layer.filters = nil;
    }
}

- (void)finish {
    [self.panel.parentWindow removeChildWindow:self.panel];
    [self.panel orderOut:nil];
    [NSNotificationCenter.defaultCenter postNotificationName:@"JiranGlassPopoverDidClose" object:self];
    self.panel = nil;
    self.surface = nil;
}

- (void)close {
    if (self.closing) return;
    self.closing = YES;
    [NSNotificationCenter.defaultCenter removeObserver:self];
    if (self.monitor) [NSEvent removeMonitor:self.monitor];
    self.monitor = nil;
    self.panel.ignoresMouseEvents = YES;
    // Include the original button in the transparent panel when the
    // calendar displaced the filter. Keep the glass at its current location.
    NSWindow *owner = self.panel.parentWindow;
    if (self.animates && owner) {
        NSRect frame = self.panel.frame;
        NSRect home = { .origin = NSMakePoint(NSMinX(owner.frame) + self.restingOrigin.x,
                                               NSMinY(owner.frame) + self.restingOrigin.y),
                        .size = frame.size };
        NSRect flight = NSUnionRect(frame, home);
        if (!NSEqualRects(frame, flight)) {
            NSRect glass = self.surface.frame;
            [self.panel setFrame:flight display:NO];
            self.surface.frame = NSOffsetRect(glass, NSMinX(frame) - NSMinX(flight),
                                             NSMinY(frame) - NSMinY(flight));
        }
    }
    [NSNotificationCenter.defaultCenter postNotificationName:@"JiranGlassPopoverWillClose" object:self];
    if (self.animates && self.isShown) {
        if (@available(macOS 26.0, *)) {
            NSGlassEffectView *glass = (NSGlassEffectView *)self.surface;
            [NSAnimationContext runAnimationGroup:^(NSAnimationContext *context) {
                context.duration = .27;
                context.timingFunction = [CAMediaTimingFunction functionWithControlPoints:.23 :0 :.25 :1];
                glass.animator.cornerRadius = NSHeight(glass.bounds) / 2;
            } completionHandler:nil];
        }
        [self performSelector:@selector(finish) withObject:nil afterDelay:.34];
    } else [self finish];
}

- (void)dismiss:(NSNotification *)notification { [self close]; }

- (void)showRelativeToRect:(NSRect)anchor ofView:(NSView *)view preferredEdge:(NSRectEdge)edge {
    NSWindow *parent = view.window;
    if (self.closing || !parent.visible || !parent.screen) return;
    if (@available(macOS 26.0, *)) {
        NSRect toolbarButton = [view convertRect:anchor toView:nil];
        NSRect button = [parent convertRectToScreen:toolbarButton];
        NSView *form = self.contentViewController.view;
        NSSize size = form.frame.size;
        NSRect screen = NSInsetRect(parent.screen.visibleFrame, 8, 8);
        CGFloat x = NSMaxX(button) - size.width;
        CGFloat y = NSMinY(button) - 6 - size.height;
        if (y < NSMinY(screen)) y = NSMaxY(button) + 6;
        x = MAX(NSMinX(screen), MIN(x, NSMaxX(screen) - size.width));
        y = MAX(NSMinY(screen), MIN(y, NSMaxY(screen) - size.height));
        // Leave room for the spring overshoot and the flight to the button.
        NSRect rect = NSMakeRect(round(x), round(y), size.width, size.height);
        NSRect bounds = NSInsetRect(NSUnionRect(rect, button), -40, -40);
        JiranGlassPanel *panel = [[JiranGlassPanel alloc] initWithContentRect:bounds
            styleMask:NSWindowStyleMaskBorderless | NSWindowStyleMaskNonactivatingPanel backing:NSBackingStoreBuffered defer:NO];
        self.panel = panel;
        self.restingOrigin = NSMakePoint(NSMinX(bounds) - NSMinX(parent.frame),
                                         NSMinY(bounds) - NSMinY(parent.frame));
        panel.becomesKeyOnlyIfNeeded = !self.dateEditor;
        panel.opaque = NO;
        panel.backgroundColor = NSColor.clearColor;
        panel.hasShadow = NO;
        panel.releasedWhenClosed = NO;
        panel.hidesOnDeactivate = NO;
        panel.appearance = parent.effectiveAppearance;
        panel.contentView.wantsLayer = YES;
        NSGlassEffectView *glass = [[NSGlassEffectView alloc] initWithFrame:
            NSOffsetRect(rect, -bounds.origin.x, -bounds.origin.y)];
        glass.style = NSGlassEffectViewStyleRegular;
        glass.cornerRadius = self.animates ? MIN(size.width, size.height) / 2 : 18;
        glass.wantsLayer = YES;
        glass.layer.shadowColor = NSColor.blackColor.CGColor;
        glass.layer.shadowOpacity = .16;
        glass.layer.shadowRadius = 13;
        glass.layer.shadowOffset = CGSizeMake(0, -4);
        form.wantsLayer = YES;
        glass.contentView = form;
        self.surface = glass;
        [panel.contentView addSubview:glass];
        [parent addChildWindow:panel ordered:NSWindowAbove];
        [panel.contentView layoutSubtreeIfNeeded];
        [NSNotificationCenter.defaultCenter postNotificationName:@"JiranGlassPopoverWillShow" object:self];
        if (self.animates) {
            // Use the menu's curved shoulder while the controls come into focus.
            [NSAnimationContext runAnimationGroup:^(NSAnimationContext *context) {
                context.duration = .36;
                context.timingFunction = [CAMediaTimingFunction functionWithControlPoints:.64 :0 :.36 :1];
                glass.animator.cornerRadius = 18;
            } completionHandler:nil];
            CIFilter *lens = rimLens(size, 1);
            if (lens && !form.layer.filters.count) {
                form.layer.filters = @[lens];
                CABasicAnimation *bend = [CABasicAnimation animationWithKeyPath:@"filters.jiranLens.inputScale"];
                bend.fromValue = @40;
                bend.toValue = @0;
                bend.duration = .34;
                bend.timingFunction = [CAMediaTimingFunction functionWithControlPoints:.42 :0 :.3 :1];
                [form.layer addAnimation:bend forKey:@"jiran.popover.lens"];
                [self performSelector:@selector(clearLens) withObject:nil afterDelay:.36];
            }
        }
        [panel orderFront:nil];
        [panel recalculateKeyViewLoop];
        if (self.dateEditor) {
            [panel makeKeyWindow];
            for (NSView *field in form.subviews) {
                if ([field isKindOfClass:NSDatePicker.class]) {
                    [panel makeFirstResponder:field];
                    break;
                }
            }
        }
        NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
        [center addObserver:self selector:@selector(dismiss:) name:NSApplicationDidResignActiveNotification object:NSApp];
        [center addObserver:self selector:@selector(dismiss:) name:NSWindowWillCloseNotification object:parent];
        [center addObserver:self selector:@selector(dismiss:) name:NSWindowWillMiniaturizeNotification object:parent];
        __weak JiranGlassPopover *weakSelf = self;
        self.monitor = [NSEvent addLocalMonitorForEventsMatchingMask:
            NSEventMaskLeftMouseDown | NSEventMaskRightMouseDown | NSEventMaskOtherMouseDown | NSEventMaskKeyDown
            handler:^NSEvent *(NSEvent *event) {
                JiranGlassPopover *host = weakSelf;
                // NSMenu owns clicks and Escape while a field is tracking.
                if (!host || [NSRunLoop.currentRunLoop.currentMode isEqualToString:NSEventTrackingRunLoopMode]) return event;
                NSWindow *owner = host.panel.parentWindow;
                if (event.window != host.panel && event.window != owner) return event;
                if (event.type == NSEventTypeKeyDown) {
                    if (event.window == owner && event.keyCode == 48) {
                        [host.panel makeKeyWindow];
                        [host.panel selectNextKeyView:nil];
                        return nil;
                    }
                    if (event.keyCode == 53) {
                        [host close];
                        return nil;
                    }
                } else if (event.window == owner) {
                    // Scope and Usage controls above the filter stay live.
                    if (host.dateEditor || event.locationInWindow.y < NSMinY(toolbarButton)) [host close];
                } else if (!NSPointInRect([host.surface convertPoint:event.locationInWindow fromView:nil], host.surface.bounds)) {
                    [host close];
                }
                return event;
            }];
    }
}
@end
