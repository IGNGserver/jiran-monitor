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
        const char *(*symbol)(const char *) = dlsym(handle, "JiranSymbolMask");
        assert(symbol);
        const char *mask = symbol("sidebar.left");
        assert(mask);
        NSData *png = [[NSData alloc] initWithBase64EncodedString:@(mask) options:0];
        NSBitmapImageRep *image = [NSBitmapImageRep imageRepWithData:png];
        assert(image.pixelsWide == 48 && image.pixelsHigh == 48 && image.hasAlpha);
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
        }
    }
    return 0;
}
