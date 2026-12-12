#import <AppKit/AppKit.h>
#include <assert.h>

extern void *JiranBeginMenu(NSMenu *menu, int count);
extern void JiranEndMenu(void *handle);

int main(void) {
    @autoreleasepool {
        [NSApplication sharedApplication];
        NSPopUpButton *button = [[NSPopUpButton alloc] initWithFrame:NSMakeRect(0, 0, 268, 38) pullsDown:NO];
        [button addItemsWithTitles:@[@"All devices", @"Studio", @"MacBook Air"]];
        NSMenu *menu = button.menu;
        NSFont *font = menu.font;
        CGFloat width = menu.minimumWidth;
        for (NSInteger index = 0; index < menu.numberOfItems; index++) {
            void *session = JiranBeginMenu(menu, 0);
            assert(menu.minimumWidth >= 168);
            // The button starts reappearing before AppKit ends tracking.
            // Check the item in this interval, not just after cleanup.
            assert(!button.selectedItem.image);
            [button selectItemAtIndex:index];
            assert(!button.selectedItem.image);
            NSRect title = [button.cell titleRectForBounds:button.bounds];
            JiranEndMenu(session);
            assert(NSEqualRects(title, [button.cell titleRectForBounds:button.bounds]));
            assert(menu.font == font && menu.minimumWidth == width);
            assert(button.indexOfSelectedItem == index);
        }
    }
}
