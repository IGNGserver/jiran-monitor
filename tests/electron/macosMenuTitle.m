#import <AppKit/AppKit.h>
#import <objc/message.h>
#include <assert.h>
#include <dlfcn.h>

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        assert(argc >= 2);
        void *handle = dlopen(argv[1], RTLD_NOW | RTLD_GLOBAL);
        assert(handle != NULL);
        [NSApplication sharedApplication];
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
            Class glassTabs = NSClassFromString(@"JiranGlassTabs");
            assert(glassTabs != nil);
            assert([glassTabs isSubclassOfClass:NSView.class]);
            NSView *bar = [[glassTabs alloc] initWithFrame:NSMakeRect(0, 0, 260, 30)];
            assert(bar != nil);
            assert(bar.mouseDownCanMoveWindow == NO);
            assert([bar acceptsFirstMouse:nil] == YES);
            SEL configureSel = NSSelectorFromString(@"configure:");
            SEL selectedSel = NSSelectorFromString(@"selectedSegment");
            SEL setSelectedSel = NSSelectorFromString(@"setSelectedSegment:");
            SEL setInteractiveSel = NSSelectorFromString(@"setInteractive:");
            assert([bar respondsToSelector:configureSel]);
            assert([bar respondsToSelector:selectedSel]);
            assert([bar respondsToSelector:setSelectedSel]);
            assert([bar respondsToSelector:setInteractiveSel]);

            NSString *invalid = @"{\"titles\":[]}";
            assert(!((BOOL (*)(id, SEL, id))objc_msgSend)(bar, configureSel, invalid));

            NSString *payload = @"{\"titles\":[\"Day\",\"Month\",\"Total\"],\"selected\":1,\"label\":\"Period\",\"interactive\":false,\"fontSize\":13}";
            assert(((BOOL (*)(id, SEL, id))objc_msgSend)(bar, configureSel, payload));
            assert(((NSInteger (*)(id, SEL))objc_msgSend)(bar, selectedSel) == 1);

            ((void (*)(id, SEL, NSInteger))objc_msgSend)(bar, setSelectedSel, 2);
            assert(((NSInteger (*)(id, SEL))objc_msgSend)(bar, selectedSel) == 2);

            NSEvent *left = [NSEvent keyEventWithType:NSEventTypeKeyDown location:NSZeroPoint
                modifierFlags:0 timestamp:0 windowNumber:0 context:nil characters:@"\uf702"
                charactersIgnoringModifiers:@"\uf702" isARepeat:NO keyCode:123];
            [bar keyDown:left];
            assert(((NSInteger (*)(id, SEL))objc_msgSend)(bar, selectedSel) == 1);
            ((void (*)(id, SEL, BOOL))objc_msgSend)(bar, setInteractiveSel, YES);

            Class backdropClass = NSClassFromString(@"JiranSidebarBackdrop");
            assert(backdropClass != nil);
            assert([backdropClass isSubclassOfClass:NSView.class]);
            NSWindow *hostWin = [[NSWindow alloc] initWithContentRect:NSMakeRect(0, 0, 1080, 720)
                styleMask:(NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskResizable | NSWindowStyleMaskFullSizeContentView)
                backing:NSBackingStoreBuffered defer:NO];
            hostWin.releasedWhenClosed = NO;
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
            assert(underlay.material == NSVisualEffectMaterialWindowBackground);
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
