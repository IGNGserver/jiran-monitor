// Test process only. Access the sample window's public AppKit views without
// sending scroll or accessibility events to the user's foreground window.
#import <AppKit/AppKit.h>

// Electron can keep reporting the requested inset while AppKit moves the
// titlebar. Read the actual window controls relative to the content's top.
int sidebarWindowButtons(NSView *view, double *positions) {
    NSWindow *window = view.window;
    NSView *content = window.contentView;
    NSWindowButton kinds[] = { NSWindowCloseButton, NSWindowMiniaturizeButton, NSWindowZoomButton };
    for (int i = 0; i < 3; i++) {
        NSButton *button = [window standardWindowButton:kinds[i]];
        if (!button || button.hiddenOrHasHiddenAncestor || button.alphaValue < 1) return 0;
        NSRect frame = [button convertRect:button.bounds toView:content];
        positions[2*i] = NSMinX(frame);
        positions[2*i+1] = content.flipped ? NSMinY(frame) : NSHeight(content.bounds) - NSMaxY(frame);
    }
    return 1;
}

static NSView *find(NSView *root, Class type, NSString *name) {
    if ([root isKindOfClass:type] && (!name || [root.identifier isEqual:name])) return root;
    for (NSView *child in root.subviews) {
        NSView *hit = find(child, type, name);
        if (hit) return hit;
    }
    return nil;
}

// Exercise the AppKit command path on a synthetic device without accessing
// the user's current window, keyboard, mouse, or Accessibility settings.
int deviceMenuProbe(NSView *view, int choice) {
    NSPopUpButton *more = (id)find(view.window.contentView, NSPopUpButton.class, @"jiran.device.more");
    if (!more) return 0;
    if (!more.pullsDown || !more.showsBorderOnlyWhileMouseInside || more.numberOfItems != 3 ||
        !more.menu.itemArray.firstObject.image || !more.accessibilityLabel.length ||
        more.bounds.size.width < 32 || more.bounds.size.height < 32) return -1;
    if (!more.menu.itemArray[1].action || !more.menu.itemArray[2].action ||
        !more.menu.itemArray[1].target || !more.menu.itemArray[2].target) return -2;
    if (choice == 1 || choice == 2) [more.menu performActionForItemAtIndex:choice];
    return 1;
}

static NSSegmentedControl *segment(NSView *root, int *skip) {
    if ([root isKindOfClass:NSSegmentedControl.class] && (*skip)-- == 0) return (id)root;
    for (NSView *child in root.subviews) {
        NSSegmentedControl *tabs = segment(child, skip);
        if (tabs) return tabs;
    }
    return nil;
}

// Sample before returning to the event loop. Waiting for renderer IPC would
// hide a one-frame jump over the toolbar when the window gets shorter.
int overviewFitsWindow(NSView *view, double left, double top) {
    NSView *parent = view.window.contentView;
    NSView *reader = find(parent, NSScrollView.class, @"jiran.overview.scroll");
    if (!reader || reader.hiddenOrHasHiddenAncestor) return -1;
    NSRect expected = NSMakeRect(left, parent.isFlipped ? top : 0,
                                 NSWidth(parent.bounds) - left, NSHeight(parent.bounds) - top);
    if (!NSEqualRects(reader.frame, expected)) return -2;
    NSRect toolbar = parent.bounds;
    if (!parent.isFlipped) toolbar.origin.y = NSHeight(toolbar) - top;
    toolbar.size.height = top;
    int controls = 0;
    for (NSView *child in parent.subviews) {
        if (child.hidden || (![child isKindOfClass:NSButton.class] &&
                             ![child isKindOfClass:NSGlassEffectView.class])) continue;
        if (!NSContainsRect(toolbar, child.frame)) return -3;
        controls++;
    }
    return controls;
}

// Electron exposes a separate accessibility hierarchy. Check that a
// suspended or detached document doesn't stay reachable from the window.
int overviewAccessibilityProbe(NSView *view) {
    NSScrollView *reader = (id)find(view.window.contentView, NSScrollView.class, @"jiran.overview.scroll");
    int count = 0;
    for (id item in view.window.accessibilityChildren) {
        if (![item isKindOfClass:NSScrollView.class] ||
            ![[(NSScrollView *)item identifier] isEqual:@"jiran.overview.scroll"]) continue;
        if (item != reader || reader.hiddenOrHasHiddenAncestor) return -1;
        count++;
    }
    if (@available(macOS 27, *)) {
        if (count == 1) {
            int groups = 0;
            for (id item in reader.accessibilityChildren) {
                if ([[item accessibilityRole] isEqual:NSAccessibilityTabGroupRole] &&
                    [[item accessibilityChildren] count] == 2) groups++;
            }
            if (groups != 2) return -2;
        }
    }
    return count;
}

// Inspect actual AppKit controls. A renderer ownership flag can't tell
// whether two groups use the same role, material, or native control size.
static int checkSegments(NSView *root, NSScrollView *scroll, int interactive, BOOL extraLarge) {
    int summary = 0, toolbar = 0;
    for (int i = 0; ; i++) {
        int skip = i;
        NSSegmentedControl *tabs = segment(root, &skip);
        if (!tabs) break;
        if (tabs.hiddenOrHasHiddenAncestor) continue;
        NSView *host = tabs.superview;
        while (host && ![host isKindOfClass:NSGlassEffectView.class]) host = host.superview;
        NSGlassEffectView *glass = (id)host;
        if (glass.contentView != tabs || glass.style != NSGlassEffectViewStyleRegular || glass.tintColor ||
            tabs.borderShape != NSControlBorderShapeCapsule ||
            !NSEqualRects([tabs convertRect:tabs.bounds toView:glass], glass.bounds) ||
            glass.cornerRadius != NSHeight(glass.bounds) / 2) return -2;
        if (@available(macOS 27, *)) {
            if (extraLarge && tabs.controlSize != NSControlSizeExtraLarge) return -3;
#if __MAC_OS_X_VERSION_MAX_ALLOWED >= 270000
            if (tabs.role != NSSegmentedControlRoleTabs) return -4;
            if (glass.effectIsInteractive != (interactive != 0)) return -5;
#endif
        }
        if (scroll && [tabs isDescendantOf:scroll]) {
            if (@available(macOS 27, *)) {
                if ([glass isDescendantOf:scroll.contentView]) return -7;
                NSView *slot = glass.identifier ? find(scroll.documentView, NSView.class, glass.identifier) : nil;
                if (!slot) return -8;
                NSRect rect = [slot convertRect:slot.bounds toView:glass];
                if (fabs(rect.origin.x) > 0.5 || fabs(rect.origin.y) > 0.5 ||
                    fabs(NSMaxX(rect) - NSWidth(glass.bounds)) > 0.5 ||
                    fabs(NSMaxY(rect) - NSHeight(glass.bounds)) > 0.5) return -9;
            }
            // visibleRect can extend past the control on modern AppKit.
            // The painted portion must match the viewport even mid-scroll.
            NSClipView *clip = scroll.contentView;
            NSRect viewport = [clip convertRect:clip.bounds toView:glass];
            NSRect expected = NSIntersectionRect(glass.bounds, viewport);
            NSRect painted = NSIntersectionRect(glass.bounds, glass.visibleRect);
            if (!NSEqualRects(expected, painted)) return -17;
            NSPoint center = NSMakePoint(NSMidX(glass.bounds), NSMidY(glass.bounds));
            NSView *hit = [scroll hitTest:[glass convertPoint:center toView:scroll.superview]];
            BOOL accepted = hit == tabs || [hit isDescendantOf:tabs];
            if (accepted != NSPointInRect(center, expected)) return -10;
            summary++;
        } else toolbar++;
    }
    if (!scroll) return toolbar;
    return toolbar == 1 && summary == 2 ? 0 : -6;
}

// Compare the real scroll view's backdrop and its AppKit panel color
// with the computed colors used on the renderer side of the handoff.
int overviewRGB(NSView *view, int panel) {
    NSScrollView *reader = (id)find(view.window.contentView, NSScrollView.class, @"jiran.overview.scroll");
    if (!reader || !reader.drawsBackground) return -1;
    __block int rgb = -1;
    [reader.effectiveAppearance performAsCurrentDrawingAppearance:^{
        NSColor *source = panel ? NSColor.controlBackgroundColor : reader.backgroundColor;
        NSColor *color = [source colorUsingColorSpace:NSColorSpace.sRGBColorSpace];
        if (color.alphaComponent != 1) return;
        rgb = (int)lround(color.redComponent * 255) << 16 |
              (int)lround(color.greenComponent * 255) << 8 |
              (int)lround(color.blueComponent * 255);
    }];
    return rgb;
}

int overviewGlassProbe(NSView *view, int interactive) {
    NSView *root = view.window.contentView;
    NSScrollView *scroll = (id)find(root, NSScrollView.class, @"jiran.overview.scroll");
    return scroll ? checkSegments(root, scroll, interactive, YES) : -1;
}

// Exercise SwiftUI's real disclosure using only the sample window's queue.
// The chevron is inside the card's 16pt inset, above 24pt of document padding.
void overviewToggleDetails(NSView *view, double gutter) {
    NSScrollView *scroll = (id)find(view.window.contentView, NSScrollView.class, @"jiran.overview.scroll");
    if (!scroll) return;
    NSPoint point = NSMakePoint(gutter + 16 + 4, NSMaxY(scroll.bounds) - 24 - 16 - 10);
    NSPoint location = [scroll convertPoint:point toView:nil];
    for (NSNumber *type in @[@(NSEventTypeLeftMouseDown), @(NSEventTypeLeftMouseUp)]) {
        NSEvent *event = [NSEvent mouseEventWithType:type.integerValue location:location modifierFlags:0
            timestamp:NSProcessInfo.processInfo.systemUptime windowNumber:scroll.window.windowNumber
            context:nil eventNumber:0 clickCount:1 pressure:1];
        [NSApp postEvent:event atStart:NO];
    }
}

// Vertical scroll offset at which the viewport edge bisects this selector.
double overviewTabEdgeOffset(NSView *view, int index, int bottom) {
    NSScrollView *scroll = (id)find(view.window.contentView, NSScrollView.class, @"jiran.overview.scroll");
    NSSegmentedControl *tabs = segment(scroll, &index);
    if (!tabs) return -1;
    CGFloat center = NSMidY([tabs convertRect:tabs.bounds toView:scroll.documentView]);
    return bottom ? center - NSHeight(scroll.documentVisibleRect) : center;
}

// A correctly sized DOM slot can still hide the last AppKit column.
int overviewDayTableFits(NSView *view) {
    NSTableView *table = (id)find(view.window.contentView, NSTableView.class, nil);
    if (table.numberOfColumns != 3 || !table.numberOfRows) return 0;
    return NSMaxX([table rectOfColumn:2]) <= table.enclosingScrollView.contentSize.width + 0.5;
}

// Only inspect controls attached by the toolbar bridge. Never count the
// window buttons or the internal subviews of a system control.
int workspaceGlassProbe(NSView *view, int interactive, int extraLarge, int tabs,
                        int buttons, int menus, int switches, int disabled) {
    NSView *root = view.window.contentView;
    int count = checkSegments(root, nil, interactive, extraLarge != 0);
    if (count < 0) return count;
    if (count != tabs) return -11;
    for (NSView *child in root.subviews) {
        if (child.hiddenOrHasHiddenAncestor) continue;
        if ([child isKindOfClass:NSSwitch.class]) {
            switches--;
            if (![(NSSwitch *)child isEnabled]) disabled--;
        } else if ([child isKindOfClass:NSButton.class]) {
            NSButton *button = (id)child;
            if (button.bezelStyle != NSBezelStyleGlass || !button.bordered) return -12;
            if (!button.enabled) disabled--;
            if ([button isKindOfClass:NSPopUpButton.class]) menus--;
            else buttons--;
        }
    }
    if (buttons) return -13;
    if (menus) return -14;
    if (switches) return -15;
    if (disabled) return -16;
    return 0;
}

double overviewProbe(NSView *view, double offset, int choice) {
    NSScrollView *scroll = (id)find(view.window.contentView, NSScrollView.class, @"jiran.overview.scroll");
    if (!scroll) return -1;
    NSClipView *clip = scroll.contentView;
    if (choice >= 0) {
        int skip = choice / 2;
        NSSegmentedControl *tabs = segment(scroll, &skip);
        if (!tabs) return -2;
        tabs.selectedSegment = choice % 2;
        [tabs sendAction:tabs.action to:tabs.target];
    }
    if (offset >= 0) {
        [clip scrollToPoint:NSMakePoint(0, offset)];
        [scroll reflectScrolledClipView:clip];
    }
    if (offset == -2) return scroll.documentView.frame.size.height - clip.bounds.size.height;
    return clip.bounds.origin.y;
}

static NSButton *memberButton(NSView *root, NSString *label) {
    if ([root isKindOfClass:NSButton.class] && [root.accessibilityLabel isEqual:label]) return (id)root;
    for (NSView *child in root.subviews) {
        NSButton *button = memberButton(child, label);
        if (button) return button;
    }
    return nil;
}

// Exercise the document directly, without waiting for a Chromium paint or
// sending input to the user's window. A separate overlay cannot pass this.
double membershipProbe(NSView *view, const char *title, double offset, int choice) {
    NSScrollView *scroll = (id)find(view.window.contentView, NSScrollView.class, @"jiran.membership.scroll");
    if (!scroll || scroll.hiddenOrHasHiddenAncestor) return -1;
    NSClipView *clip = scroll.contentView;
    if (offset == -2) return NSHeight(scroll.documentView.frame) - NSHeight(clip.bounds);
    if (!title) return clip.bounds.origin.y;
    NSButton *button = memberButton(scroll.documentView, [NSString stringWithUTF8String:title]);
    if (!button || button.bezelStyle != NSBezelStyleGlass || !button.enabled) return -3;
    if (offset == -3 && [button isKindOfClass:NSPopUpButton.class]) return [(NSPopUpButton *)button indexOfSelectedItem];
    NSRect before = [button convertRect:button.bounds toView:scroll];
    CGFloat previous = NSMinY(clip.bounds);
    if (offset >= 0) {
        [clip scrollToPoint:NSMakePoint(0, offset)];
        [scroll reflectScrolledClipView:clip];
    }
    CGFloat y = NSMinY(clip.bounds);
    NSRect after = [button convertRect:button.bounds toView:scroll];
    if (fabs((NSMidY(after) - NSMidY(before)) - (scroll.isFlipped ? previous - y : y - previous)) > 0.5) return -4;
    NSPoint center = NSMakePoint(NSMidX(after), NSMidY(after));
    BOOL visible = NSPointInRect(center, clip.frame);
    NSView *hit = [scroll hitTest:[scroll convertPoint:center toView:scroll.superview]];
    if ((hit == button || [hit isDescendantOf:button]) != visible) return -5;
    if (choice >= 0) {
        if (!visible) return -6;
        if ([button isKindOfClass:NSPopUpButton.class]) [(NSPopUpButton *)button selectItemAtIndex:choice];
        if (![button sendAction:button.action to:button.target]) return -7;
    }
    return y;
}

int workspaceEditorProbe(NSView *view, int action) {
    NSView *root = view.window.contentView;
    NSSearchField *field = (id)find(root, NSSearchField.class, nil);
    NSTableView *table = (id)find(root, NSTableView.class, nil);
    if (action == 3) return find(root, NSSecureTextField.class, nil) != nil;
    if (action == 10) {
        NSSecureTextField *secure = (id)find(root, NSSecureTextField.class, nil);
        if (!secure) return -1;
        secure.stringValue = @"sample-input";
        [secure sendAction:secure.action to:secure.target];
        return 1;
    }
    if (action == 11) {
        for (NSView *container in root.subviews) {
            for (NSView *child in container.subviews) {
                if (![child isKindOfClass:NSTextField.class]) continue;
                NSTextField *input = (id)child;
                if (![input.placeholderString isEqual:@"http://hub-host:17321"]) continue;
                input.stringValue = @"https://example.invalid";
                [input sendAction:input.action to:input.target];
                return 1;
            }
        }
        return -1;
    }
    if (action == 4) return field == nil;
    if (action == 5) return (int)table.numberOfRows;
    if (action == 6) {
        if (!table || !table.numberOfColumns) return -1;
        [table.delegate tableView:table didClickTableColumn:table.tableColumns[0]];
        return 1;
    }
    if (action == 7 || action == 8 || action == 9) {
        int col = action == 9 ? 1 : 0;
        int row = action == 8 ? 1 : 0;
        if (col < 0 || table.numberOfRows <= row) return -2;
        NSButton *button = (id)[table viewAtColumn:col row:row makeIfNecessary:YES];
        if (![button isKindOfClass:NSButton.class]) return -3;
        [button performClick:nil];
        return 1;
    }
    if (!field) return -1;
    if (action == 1 || action == 2) {
        field.stringValue = action == 1 ? @"gpt" : @"";
        [field sendAction:field.action to:field.target];
    }
    return (int)table.numberOfRows;
}
