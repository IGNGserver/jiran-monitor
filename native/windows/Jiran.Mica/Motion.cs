using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Hosting;
using System.Numerics;

namespace Jiran.Mica;

public sealed partial class Workspace
{
    // Use the compositor: never animate layout or replace the system selection indicator.
    private void Enter(FrameworkElement element, int direction = 0, bool navigation = false)
    {
        if (page.Flag("quiet") || page.Flag("reduceMotion") || !colors.AnimationsEnabled) return;
        var visual = ElementCompositionPreview.GetElementVisual(element);
        var compositor = visual.Compositor;
        ElementCompositionPreview.SetIsTranslationEnabled(element, true);
        var duration = TimeSpan.FromMilliseconds(navigation ? 250 : 167);
        var ease = compositor.CreateCubicBezierEasingFunction(Vector2.Zero, new Vector2(0, 1));
        var slide = compositor.CreateVector3KeyFrameAnimation();
        slide.Duration = duration;
        slide.InsertKeyFrame(0, new Vector3(direction * 10, navigation ? 10 : direction == 0 ? 4 : 0, 0));
        slide.InsertKeyFrame(1, Vector3.Zero, ease);
        var fade = compositor.CreateScalarKeyFrameAnimation();
        fade.Duration = duration;
        fade.InsertKeyFrame(0, 0.3f);
        fade.InsertKeyFrame(1, 1, ease);
        visual.StartAnimation("Translation", slide);
        visual.StartAnimation("Opacity", fade);
    }
}
