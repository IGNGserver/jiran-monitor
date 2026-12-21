#import <AppKit/AppKit.h>

// macOS 26 SDK builds can also run on 27. Use the same public selectors
// as the toolbar there, without sending them to a macOS 26 object.
#if __MAC_OS_X_VERSION_MAX_ALLOWED < 270000
@interface NSSegmentedControl (JiranTabsOn27)
- (void)setRole:(NSInteger)role API_AVAILABLE(macos(27.0));
@end
@interface NSGlassEffectView (JiranInteractionOn27)
@property BOOL effectIsInteractive API_AVAILABLE(macos(27.0));
@end
#endif

// Reuse the toolbar's tracking and arrow-key handling without linking the
// Swift component into the menu library used on pre-Glass systems.
static inline void JiranConfigureOverviewSegments(NSSegmentedControl *_Nonnull control) {
    control.trackingMode = NSSegmentSwitchTrackingSelectOne;
    control.continuous = NO;
    control.borderShape = NSControlBorderShapeCapsule;
    if (@available(macOS 27, *)) {
#if __MAC_OS_X_VERSION_MAX_ALLOWED >= 270000
        control.role = NSSegmentedControlRoleTabs;
#else
        [control setRole:1]; // NSSegmentedControlRoleTabs
#endif
        control.controlSize = NSControlSizeExtraLarge;
    } else {
        control.controlSize = NSControlSizeLarge;
    }
    control.segmentDistribution = NSSegmentDistributionFill;
}

static inline void JiranSetOverviewInteraction(NSGlassEffectView *_Nonnull glass, BOOL interactive) {
    if (@available(macOS 27, *)) {
        if (glass.effectIsInteractive != interactive) glass.effectIsInteractive = interactive;
    }
}
