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
