using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Hosting;
using Microsoft.UI.Xaml.Media;
using Microsoft.UI.Xaml.Media.Animation;
using System.Numerics;
using System.Runtime.CompilerServices;
using Windows.Foundation;

namespace Jiran.Mica;

public sealed partial class Workspace
{
    private bool MotionEnabled => !page.Flag("reduceMotion") && colors.AnimationsEnabled;

    private sealed class HeightState
    {
        public Storyboard? Storyboard;
        public double Width;
        public bool Hooked;
        public bool Clipping;
        public Action? Complete;
    }

    private sealed class CollapsibleSlot
    {
        public readonly Grid Host = new()
        {
            Visibility = Visibility.Collapsed,
            VerticalAlignment = VerticalAlignment.Top
        };
        public UIElement? Current;
        public bool Open;
    }

    private readonly ConditionalWeakTable<FrameworkElement, HeightState> heightStates = new();

    // Keep system selection indicators native; animate content entrances on the
    // compositor and smoothly interpolate container height deltas on changes.
    private void Enter(FrameworkElement element, int direction = 0, bool navigation = false)
    {
        if (page.Flag("quiet") || !MotionEnabled) return;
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

    private void FadeIn(FrameworkElement element, float offsetY = -4f, int durationMs = 167)
    {
        if (!ready || !MotionEnabled) return;
        var visual = ElementCompositionPreview.GetElementVisual(element);
        var compositor = visual.Compositor;
        ElementCompositionPreview.SetIsTranslationEnabled(element, true);
        var duration = TimeSpan.FromMilliseconds(durationMs);
        var ease = compositor.CreateCubicBezierEasingFunction(new Vector2(0.1f, 0.9f), new Vector2(0.2f, 1f));
        var fade = compositor.CreateScalarKeyFrameAnimation();
        fade.Duration = duration;
        fade.InsertKeyFrame(0, 0f);
        fade.InsertKeyFrame(1, 1f, ease);
        visual.StartAnimation("Opacity", fade);
        if (offsetY != 0f)
        {
            var slide = compositor.CreateVector3KeyFrameAnimation();
            slide.Duration = duration;
            slide.InsertKeyFrame(0, new Vector3(0, offsetY, 0));
            slide.InsertKeyFrame(1, Vector3.Zero, ease);
            visual.StartAnimation("Translation", slide);
        }
    }

    private static void FadeOpacity(UIElement element, float from, float to, int durationMs = 180)
    {
        var visual = ElementCompositionPreview.GetElementVisual(element);
        var compositor = visual.Compositor;
        var fade = compositor.CreateScalarKeyFrameAnimation();
        fade.Duration = TimeSpan.FromMilliseconds(durationMs);
        fade.InsertKeyFrame(0, from);
        fade.InsertKeyFrame(1, to, compositor.CreateCubicBezierEasingFunction(new Vector2(0.1f, 0.9f), new Vector2(0.2f, 1f)));
        visual.StartAnimation("Opacity", fade);
    }

    private static void ResetOpacity(UIElement element)
    {
        var visual = ElementCompositionPreview.GetElementVisual(element);
        visual.StopAnimation("Opacity");
        visual.Opacity = 1f;
    }

    private static void ApplyClip(FrameworkElement element, double width, double height)
    {
        if (element is Border border && border.Child is UIElement child)
        {
            double w = Math.Max(0, width - border.Padding.Left - border.Padding.Right
                - border.BorderThickness.Left - border.BorderThickness.Right);
            double h = Math.Max(0, height - border.Padding.Top - border.Padding.Bottom
                - border.BorderThickness.Top - border.BorderThickness.Bottom);
            child.Clip = new RectangleGeometry { Rect = new Rect(0, 0, w, h) };
            return;
        }
        element.Clip = new RectangleGeometry { Rect = new Rect(0, 0, Math.Max(0, width), Math.Max(0, height)) };
    }

    private static void ClearClip(FrameworkElement element)
    {
        if (element is Border border && border.Child is UIElement child) child.Clip = null;
        element.Clip = null;
    }

    private void StopHeight(FrameworkElement element, bool clearHeight = true)
    {
        if (heightStates.TryGetValue(element, out var state))
        {
            state.Complete = null;
            if (state.Storyboard != null)
            {
                var sb = state.Storyboard;
                state.Storyboard = null;
                sb.Stop();
            }
            state.Clipping = false;
        }
        ClearClip(element);
        if (clearHeight) element.Height = double.NaN;
    }

    private void StartHeight(FrameworkElement element, double from, double to, double width,
        int durationMs = 200, bool clearOnComplete = true, Action? onComplete = null)
    {
        StopHeight(element, clearHeight: false);
        var state = heightStates.GetOrCreateValue(element);
        if (!state.Hooked)
        {
            state.Hooked = true;
            element.SizeChanged += (_, e) =>
            {
                if (!heightStates.TryGetValue(element, out var active) || active.Storyboard == null) return;
                if (active.Width > 0 && Math.Abs(e.NewSize.Width - active.Width) > 0.5)
                {
                    var done = active.Complete;
                    StopHeight(element, clearHeight: true);
                    done?.Invoke();
                    return;
                }
                if (active.Clipping) ApplyClip(element, e.NewSize.Width, e.NewSize.Height);
            };
            element.Unloaded += (_, _) => StopHeight(element, clearHeight: true);
        }
        state.Width = width;
        state.Clipping = true;
        state.Complete = onComplete;
        element.Height = from;
        ApplyClip(element, width, from);

        var anim = new DoubleAnimation
        {
            From = from,
            To = to,
            Duration = new Duration(TimeSpan.FromMilliseconds(durationMs)),
            EnableDependentAnimation = true,
            EasingFunction = new ExponentialEase { EasingMode = EasingMode.EaseOut, Exponent = 5 }
        };
        Storyboard.SetTarget(anim, element);
        Storyboard.SetTargetProperty(anim, "Height");
        var sb = new Storyboard();
        sb.Children.Add(anim);
        state.Storyboard = sb;
        sb.Completed += (_, _) =>
        {
            if (!ReferenceEquals(state.Storyboard, sb)) return;
            var done = state.Complete;
            state.Complete = null;
            state.Storyboard = null;
            state.Clipping = false;
            sb.Stop();
            ClearClip(element);
            element.Height = clearOnComplete ? double.NaN : to;
            done?.Invoke();
        };
        sb.Begin();
    }
}
