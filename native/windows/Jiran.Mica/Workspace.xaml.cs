using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using System.Text.Json.Nodes;

namespace Jiran.Mica;

public sealed partial class Workspace : Window
{
    private readonly Action<object> send;
    internal Workspace(Action<object> send)
    {
        this.send = send;
        InitializeComponent();
        SystemBackdrop = new Microsoft.UI.Xaml.Media.MicaBackdrop();
        ExtendsContentIntoTitleBar = true;
        SetTitleBar(Caption);
        AppWindow.Resize(new Windows.Graphics.SizeInt32(1180, 780));
        AppWindow.Closing += (_, e) => { e.Cancel = true; send(new { type = "close" }); };
        Refresh.Click += (_, _) => send(new { type = "refresh" });
    }

    internal void Receive(JsonObject frame)
    {
        switch (frame.Text("type"))
        {
            case "show": Activate(); send(new { type = "shown" }); break;
            case "hide": AppWindow.Hide(); break;
            case "page":
                Title = Caption.Title = frame.Text("brand");
                Heading.Text = frame.Text("title");
                send(new { type = "ready" });
                break;
        }
    }
}
