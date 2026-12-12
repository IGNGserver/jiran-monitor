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

// A filter contains live controls, so it needs a key panel rather than NSMenu
// tracking. Keep presentation and dismissal on the same run loop as NSPopover.
@interface JiranFilterPanel : NSPanel
@end
@implementation JiranFilterPanel
- (BOOL)canBecomeKeyWindow { return YES; }
@end

@interface JiranFilterPopover : NSObject
@property(nonatomic, strong) NSViewController *contentViewController;
@property(nonatomic, strong) JiranFilterPanel *panel;
@property(nonatomic, strong) NSView *surface;
@property(nonatomic, strong) id monitor;
@property(nonatomic) BOOL animates, closing;
@end

@implementation JiranFilterPopover
- (BOOL)isShown { return self.panel.visible; }

- (void)clearLens {
    CALayer *layer = self.contentViewController.view.layer;
    if (layer.filters.count == 1 && [[layer.filters.firstObject name] isEqualToString:@"jiranLens"]) {
        layer.filters = nil;
    }
}

- (void)finish {
    [self.panel.parentWindow removeChildWindow:self.panel];
    [self.panel orderOut:nil];
    [NSNotificationCenter.defaultCenter postNotificationName:@"JiranFilterDidClose" object:self];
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
    [NSNotificationCenter.defaultCenter postNotificationName:@"JiranFilterWillClose" object:self];
    if (self.animates && self.isShown) {
        [self performSelector:@selector(finish) withObject:nil afterDelay:.18];
    } else [self finish];
}

- (void)dismiss:(NSNotification *)notification { [self close]; }

- (void)showRelativeToRect:(NSRect)anchor ofView:(NSView *)view preferredEdge:(NSRectEdge)edge {
    NSWindow *parent = view.window;
    if (self.closing || !parent.visible || !parent.screen) return;
    if (@available(macOS 26.0, *)) {
        NSRect button = [parent convertRectToScreen:[view convertRect:anchor toView:nil]];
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
        JiranFilterPanel *panel = [[JiranFilterPanel alloc] initWithContentRect:bounds
            styleMask:NSWindowStyleMaskBorderless backing:NSBackingStoreBuffered defer:NO];
        self.panel = panel;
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
        [NSNotificationCenter.defaultCenter postNotificationName:@"JiranFilterWillShow" object:self];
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
                [form.layer addAnimation:bend forKey:@"jiran.filter.lens"];
                [self performSelector:@selector(clearLens) withObject:nil afterDelay:.36];
            }
        }
        [panel makeKeyAndOrderFront:nil];
        [panel recalculateKeyViewLoop];
        NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
        [center addObserver:self selector:@selector(dismiss:) name:NSApplicationDidResignActiveNotification object:NSApp];
        [center addObserver:self selector:@selector(dismiss:) name:NSWindowWillCloseNotification object:parent];
        [center addObserver:self selector:@selector(dismiss:) name:NSWindowWillMiniaturizeNotification object:parent];
        __weak JiranFilterPopover *weakSelf = self;
        self.monitor = [NSEvent addLocalMonitorForEventsMatchingMask:
            NSEventMaskLeftMouseDown | NSEventMaskRightMouseDown | NSEventMaskOtherMouseDown | NSEventMaskKeyDown
            handler:^NSEvent *(NSEvent *event) {
                JiranFilterPopover *host = weakSelf;
                // NSMenu owns clicks and Escape while a field is tracking.
                if (!host || [NSRunLoop.currentRunLoop.currentMode isEqualToString:NSEventTrackingRunLoopMode]) return event;
                if (event.type == NSEventTypeKeyDown) {
                    if (event.window == host.panel && event.keyCode == 53) {
                        [host close];
                        return nil;
                    }
                } else if (event.window != host.panel ||
                    !NSPointInRect([host.surface convertPoint:event.locationInWindow fromView:nil], host.surface.bounds)) {
                    [host close];
                }
                return event;
            }];
    }
}
@end
