#import <AppKit/AppKit.h>
#import <QuartzCore/QuartzCore.h>
#import <objc/message.h>
#include <assert.h>
#include <dlfcn.h>

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        assert(argc >= 2);
        void *handle = dlopen(argv[1], RTLD_NOW | RTLD_GLOBAL);
        assert(handle != NULL);
        [NSApplication sharedApplication];
        size_t (*readColors)(void *, size_t) = dlsym(handle, "JiranReadColors");
        assert(readColors);
        unsigned char buffer[2048];
        assert(readColors(buffer, 1) == 0);
        NSAppearance *previous = NSApp.appearance;
        size_t length = readColors(buffer, sizeof(buffer));
        assert(length > 0 && length <= sizeof(buffer));
        NSDictionary *palette = [NSJSONSerialization JSONObjectWithData:[NSData dataWithBytes:buffer length:length]
                                                                options:0 error:NULL];
        assert(NSApp.appearance == previous);
        assert([palette[@"showBorders"] isKindOfClass:NSNumber.class]);
#if __MAC_OS_X_VERSION_MAX_ALLOWED >= 260100
        if (@available(macOS 26.1, *)) assert([palette[@"borderNotification"] length] > 0);
#endif
        assert(![palette[@"light"][@"label"] isEqual:palette[@"dark"][@"label"]]);
        for (NSString *theme in @[@"light", @"dark"]) {
            for (NSString *role in @[@"accent", @"label", @"focus", @"separator", @"window", @"green", @"red", @"orange"]) {
                NSString *hex = palette[theme][role];
                assert(hex.length == 9 && [hex hasPrefix:@"#"]);
            }
        }
        NSPopUpButton *button = [[NSPopUpButton alloc] initWithFrame:NSMakeRect(0, 0, 268, 30) pullsDown:NO];
        [button addItemsWithTitles:@[@"All devices", @"Studio", @"MacBook Air"]];
        NSMenu *menu = button.menu;
        NSFont *font = menu.font;
        CGFloat width = menu.minimumWidth;
        for (NSInteger index = 0; index < menu.numberOfItems; index++) {
            NSRect title = [button.cell titleRectForBounds:button.bounds];
            [button selectItemAtIndex:index];
            assert(!button.selectedItem.image);

            assert(NSMinX(title) == NSMinX([button.cell titleRectForBounds:button.bounds]));
            assert(menu.font == font && menu.minimumWidth == width);
            assert(button.indexOfSelectedItem == index);
        }
        Class segments = NSClassFromString(@"JiranSegments");
        assert([segments isSubclassOfClass:NSSegmentedControl.class]);
        for (NSString *name in @[@"mouseDown:", @"mouseDragged:", @"mouseUp:", @"sendAction:to:", @"drawRect:"]) {
            SEL sel = NSSelectorFromString(name);
            assert([segments instanceMethodForSelector:sel] == [NSSegmentedControl instanceMethodForSelector:sel]);
        }
        NSSegmentedControl *tabs = [[segments alloc] initWithFrame:NSMakeRect(0, 0, 240, 30)];
        tabs.segmentCount = 3;
        tabs.selectedSegment = 0;
        [tabs setEnabled:NO forSegment:1];
        NSEvent *right = [NSEvent keyEventWithType:NSEventTypeKeyDown location:NSZeroPoint
            modifierFlags:0 timestamp:0 windowNumber:0 context:nil characters:@"\uf703"
            charactersIgnoringModifiers:@"\uf703" isARepeat:NO keyCode:124];
        [tabs keyDown:right];
        assert(tabs.selectedSegment == 2);
        assert([NSClassFromString(@"JiranPopover") isSubclassOfClass:NSPopover.class]);

        NSTextField *label = [NSTextField labelWithString:@"Client"];
        SEL alignSel = NSSelectorFromString(@"jiranAlignTrailing");
        assert([label respondsToSelector:alignSel]);
        ((void (*)(id, SEL))objc_msgSend)(label, alignSel);
        assert(label.alignment == NSTextAlignmentRight);

        NSView *surface = [[NSView alloc] initWithFrame:NSMakeRect(0, 0, 120, 40)];
        SEL continuousSel = NSSelectorFromString(@"jiranApplyContinuousCorners");
        SEL alignedFrameSel = NSSelectorFromString(@"jiranSetAlignmentFrame:");
        SEL fadeSel = NSSelectorFromString(@"jiranFadeIn:");
        assert([surface respondsToSelector:continuousSel]);
        assert([surface respondsToSelector:alignedFrameSel]);
        assert([surface respondsToSelector:fadeSel]);
        ((void (*)(id, SEL))objc_msgSend)(surface, continuousSel);
        ((void (*)(id, SEL, NSRect))objc_msgSend)(surface, alignedFrameSel, NSMakeRect(10, 12, 120, 32));
        assert(NSWidth(surface.frame) >= 120 && NSHeight(surface.frame) >= 32);
        ((void (*)(id, SEL, double))objc_msgSend)(surface, fadeSel, 0.16);

        if (NSClassFromString(@"NSGlassEffectView") != nil) {
            NSImage *sidebar = [NSImage imageWithSystemSymbolName:@"sidebar.left" accessibilityDescription:nil];
            NSButton *toggle = [NSButton buttonWithImage:sidebar target:nil action:NULL];
            if (@available(macOS 26.0, *)) {
                toggle.bezelStyle = NSBezelStyleGlass;
                toggle.borderShape = NSControlBorderShapeCircle;
            }
            NSRect slot = NSMakeRect(98, 11, 32, 32);
            ((void (*)(id, SEL, NSRect))objc_msgSend)(toggle, alignedFrameSel, slot);
            assert(NSEqualRects([toggle alignmentRectForFrame:toggle.frame], slot));
            assert(toggle.symbolConfiguration);
            NSView *comparison = [[NSClassFromString(@"JiranCompareBar") alloc] initWithFrame:NSMakeRect(0, 0, 620, 56)];
            BOOL (*configure)(id, SEL, id) = (void *)objc_msgSend;
            SEL update = NSSelectorFromString(@"configure:");
            NSButton *start = nil;
            NSString *longName = @"sample-model-with-a-very-long-name-and-a-distinct-suffix-2026";
            CGFloat longWidth = 0;
            NSArray *longNames = @[longName, [longName stringByAppendingString:@"-2"],
                                   [longName stringByAppendingString:@"-3"], [longName stringByAppendingString:@"-4"]];
            for (NSArray *models in @[@[], @[longName, @"B"], @[@"B", longName], @[@"A", @"B", @"C", @"D"], @[@"C"], @[], longNames]) {
                BOOL compact = models == longNames;
                if (compact) [comparison setFrameSize:NSMakeSize(648, 44)];
                NSDictionary *state = @{@"models": models, @"label": compact ? @"4 / 4 models selected" : @"Models",
                                        @"start": compact ? @"Compare (4)" : @"Compare", @"clear": @"Clear", @"remove": @"Remove"};
                NSData *data = [NSJSONSerialization dataWithJSONObject:state options:0 error:nil];
                assert(configure(comparison, update, [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding]));
                [comparison layoutSubtreeIfNeeded];
                NSButton *current = [comparison valueForKey:@"startButton"];
                if (!start) start = current;
                assert(start == current && start.enabled == (models.count >= 2));
                assert(NSWidth(comparison.bounds) - NSMaxX(start.frame) == NSMinY(start.frame));
                assert(comparison.subviews.count == 2 + models.count + (models.count > 0));
                NSArray *chips = [comparison valueForKey:@"chips"];
                assert([[chips valueForKey:@"title"] isEqual:models]);
                NSButton *clear = [comparison valueForKey:@"clearButton"];
                for (NSButton *chip in chips) {
                    assert(NSWidth(chip.frame) > 0 && NSMaxX(chip.frame) <= NSMinX(clear.frame));
                    if (compact) {
                        assert(NSWidth(chip.frame) >= 64 && NSMinY(chip.frame) > 0);
                        assert([chip.accessibilityLabel containsString:chip.title]);
                    } else if ([chip.title isEqual:longName]) {
                        if (longWidth) assert(longWidth == NSWidth(chip.frame));
                        longWidth = NSWidth(chip.frame);
                    }
                }
            }
            if (@available(macOS 26.0, *)) {
                NSGlassEffectView *glass = [[NSGlassEffectView alloc] initWithFrame:comparison.frame];
                glass.style = NSGlassEffectViewStyleClear;
                ((void (*)(id, SEL, id))objc_msgSend)(comparison, NSSelectorFromString(@"jiranConfigureGlass:"), glass);
                assert(glass.style == NSGlassEffectViewStyleRegular);
                assert(glass.layer.shadowOpacity == 0);
            }

            SEL fit = NSSelectorFromString(@"jiranFitSlot:");
            assert([tabs respondsToSelector:fit]);
            for (NSString *title in @[@"Yesterday", @"昨天", @"昨日", @"本週", @"어제"]) {
                [tabs setLabel:title forSegment:0];
                [tabs setLabel:@"Month" forSegment:1];
                [tabs setLabel:@"Total" forSegment:2];
                NSRect slot = NSMakeRect(4, 6, 320, 32);
                assert(((BOOL (*)(id, SEL, NSRect))objc_msgSend)(tabs, fit, slot));
                assert(NSContainsRect(slot, tabs.frame));
                assert(NSWidth(tabs.frame) >= tabs.intrinsicContentSize.width);
                assert(!((BOOL (*)(id, SEL, NSRect))objc_msgSend)(tabs, fit, NSMakeRect(0, 0, 20, 16)));
            }

            if (@available(macOS 27.0, *)) {
#if __MAC_OS_X_VERSION_MAX_ALLOWED >= 270000
                tabs.role = NSSegmentedControlRoleTabs;
#endif
                SEL fitGlass = NSSelectorFromString(@"jiranFitGlassSlot:");
                tabs.borderShape = NSControlBorderShapeCapsule;
                NSArray *periods = @[@"今日", @"昨天", @"本周", @"本月", @"累计"];
                tabs.segmentCount = periods.count;
                tabs.controlSize = NSControlSizeExtraLarge;
                for (NSInteger i = 0; i < tabs.segmentCount; i++) [tabs setLabel:periods[i] forSegment:i];
                NSRect toolbar = NSMakeRect(0, 0, 262, 38);
                assert(((BOOL (*)(id, SEL, NSRect))objc_msgSend)(tabs, fitGlass, toolbar));
                for (NSInteger i = 0; i < tabs.segmentCount; i++) {
                    assert([[tabs toolTipForSegment:i] isEqualToString:periods[i]]);
                }
                assert(tabs.controlSize == NSControlSizeExtraLarge && NSContainsRect(toolbar, tabs.frame));
                assert(!((BOOL (*)(id, SEL, NSRect))objc_msgSend)(tabs, fitGlass, NSMakeRect(0, 0, 60, 38)));
                tabs.segmentCount = 2;
                tabs.controlSize = NSControlSizeLarge;
                [tabs setLabel:@"全部" forSegment:0];
                [tabs setLabel:@"近一年" forSegment:1];
                NSRect slot = NSMakeRect(0, 0, 116, 28);
                assert(((BOOL (*)(id, SEL, NSRect))objc_msgSend)(tabs, fitGlass, slot));
                assert(tabs.controlSize == NSControlSizeLarge);
                NSGlassEffectView *glass = [[NSGlassEffectView alloc] initWithFrame:tabs.frame];
                glass.contentView = tabs;
                [glass layoutSubtreeIfNeeded];
                assert(NSEqualRects([tabs convertRect:tabs.bounds toView:glass], glass.bounds));
                assert(NSMidY(glass.frame) == NSMidY(slot));
            }

            Class backdropClass = NSClassFromString(@"JiranSidebarBackdrop");
            assert(backdropClass != nil);
            assert([backdropClass isSubclassOfClass:NSView.class]);
            NSWindow *hostWin = [[NSWindow alloc] initWithContentRect:NSMakeRect(0, 0, 1080, 720)
                styleMask:(NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskResizable | NSWindowStyleMaskFullSizeContentView)
                backing:NSBackingStoreBuffered defer:NO];
            hostWin.releasedWhenClosed = NO;
            // Simulate Electron exposing the web area but omitting native peers.
            void (*syncAX)(void *, const uintptr_t *, size_t) = dlsym(handle, "JiranUpdateToolbarAccessibility");
            assert(syncAX);
            NSArray *original = [hostWin.accessibilityChildren copy];
            assert(original.count);
            hostWin.accessibilityChildren = original;
            [hostWin.contentView addSubview:toggle];
            uintptr_t control = (uintptr_t)(__bridge void *)toggle;
            void *content = (__bridge void *)hostWin.contentView;
            syncAX(content, &control, 1);
            NSArray *visible = hostWin.accessibilityChildren;
            assert(visible.count == original.count + 1);
            assert([[visible.firstObject accessibilityRole] isEqualToString:NSAccessibilityButtonRole]);
            syncAX(content, &control, 1);
            assert([hostWin.accessibilityChildren isEqualToArray:visible]);
            toggle.hidden = YES;
            syncAX(content, &control, 1);
            assert([hostWin.accessibilityChildren isEqualToArray:original]);
            toggle.hidden = NO;
            syncAX(content, &control, 1);
            syncAX(content, NULL, 0);
            assert([hostWin.accessibilityChildren isEqualToArray:original]);
            [toggle removeFromSuperview];
            NSView *backdrop = [[backdropClass alloc] initWithFrame:hostWin.contentView.bounds];
            assert(backdrop != nil);
            assert(backdrop.isOpaque == NO);
            assert(backdrop.mouseDownCanMoveWindow == NO);
            assert([backdrop hitTest:NSMakePoint(40, 40)] == nil);
            [hostWin.contentView addSubview:backdrop positioned:NSWindowBelow relativeTo:nil];

            SEL syncSidebarSel = NSSelectorFromString(@"jiranSyncSidebar:");
            SEL backdropModeSel = NSSelectorFromString(@"jiranBackdropMode");
            SEL refreshBackdropSel = NSSelectorFromString(@"jiranRefreshBackdrop");
            assert([backdrop respondsToSelector:syncSidebarSel]);
            assert([backdrop respondsToSelector:backdropModeSel]);
            assert([backdrop respondsToSelector:refreshBackdropSel]);

            assert(!((BOOL (*)(id, SEL, id))objc_msgSend)(backdrop, syncSidebarSel, @"{}"));

            NSString *floatingPayload = @"{\"x\":8,\"y\":8,\"width\":220,\"height\":704,\"radius\":16,\"floating\":true}";
            assert(((BOOL (*)(id, SEL, id))objc_msgSend)(backdrop, syncSidebarSel, floatingPayload));
            NSInteger floatingMode = ((NSInteger (*)(id, SEL))objc_msgSend)(backdrop, backdropModeSel);
            assert(floatingMode >= 1 && floatingMode <= 3);
            assert(backdrop.subviews.count >= 2);
            assert([backdrop.subviews.firstObject isKindOfClass:NSVisualEffectView.class]);
            NSVisualEffectView *underlay = (NSVisualEffectView *)backdrop.subviews.firstObject;
            assert(underlay.material == NSVisualEffectMaterialSidebar);
            assert(underlay.blendingMode == NSVisualEffectBlendingModeBehindWindow);
            assert([underlay hitTest:NSMakePoint(40, 40)] == nil);
            assert(underlay.maskImage != nil);
            ((void (*)(id, SEL))objc_msgSend)(backdrop, refreshBackdropSel);

            NSString *abuttedPayload = @"{\"x\":0,\"y\":0,\"width\":224,\"height\":720,\"radius\":0,\"floating\":false}";
            assert(((BOOL (*)(id, SEL, id))objc_msgSend)(backdrop, syncSidebarSel, abuttedPayload));
            NSInteger abuttedMode = ((NSInteger (*)(id, SEL))objc_msgSend)(backdrop, backdropModeSel);
            assert(abuttedMode >= 1 && abuttedMode <= 3);
            assert(underlay.maskImage == nil);
            ((void (*)(id, SEL))objc_msgSend)(backdrop, refreshBackdropSel);

            [backdrop removeFromSuperview];
            [hostWin close];
        }
    }
    return 0;
}
