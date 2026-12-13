#import <AppKit/AppKit.h>
#include <assert.h>

int main(void) {
    @autoreleasepool {
        [NSApplication sharedApplication];
        NSPopUpButton *button = [[NSPopUpButton alloc] initWithFrame:NSMakeRect(0, 0, 268, 38) pullsDown:NO];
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
        NSSegmentedControl *tabs = [[segments alloc] initWithFrame:NSMakeRect(0, 0, 240, 38)];
        tabs.segmentCount = 3;
        tabs.selectedSegment = 0;
        [tabs setEnabled:NO forSegment:1];
        NSEvent *right = [NSEvent keyEventWithType:NSEventTypeKeyDown location:NSZeroPoint
            modifierFlags:0 timestamp:0 windowNumber:0 context:nil characters:@"\uf703"
            charactersIgnoringModifiers:@"\uf703" isARepeat:NO keyCode:124];
        [tabs keyDown:right];
        assert(tabs.selectedSegment == 2);
        assert([NSClassFromString(@"JiranPopover") isSubclassOfClass:NSPopover.class]);
    }
}
