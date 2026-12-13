using Microsoft.UI.Xaml;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Jiran.Mica;

public partial class App : Application
{
    private Workspace? window;
    private readonly StreamWriter output = new(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true };

    public App() => InitializeComponent();

    protected override void OnLaunched(LaunchActivatedEventArgs args)
    {
        try { window = new Workspace(Send); }
        catch (Exception error) { Send(new { type = "error", reason = error.ToString() }); Exit(); return; }
        _ = Task.Run(Read);
    }

    private void Send(object message)
    {
        try { output.WriteLine(JsonSerializer.Serialize(message)); }
        catch (IOException) { Exit(); }
    }

    // Only the owning Electron process has these anonymous pipe handles.
    private async Task Read()
    {
        var queue = window!.DispatcherQueue;
        using var input = new StreamReader(Console.OpenStandardInput(), Encoding.UTF8);
        try
        {
            while (await input.ReadLineAsync() is string line)
            {
                var message = JsonNode.Parse(line)!.AsObject();
                if (!queue.TryEnqueue(() => {
                    try { window.Receive(message); }
                    catch (Exception e) { Send(new { type = "error", reason = e.GetType().Name + e.StackTrace }); Exit(); }
                })) break;
            }
        }
        finally { queue.TryEnqueue(Exit); }
    }
}

internal static class Fields
{
    public static string Text(this JsonNode? node, string key) => node?[key]?.ToString() ?? "";
    public static bool Flag(this JsonNode? node, string key) => node?[key]?.GetValue<bool>() == true;
    public static int Int(this JsonNode? node, string key) => node?[key]?.GetValue<int>() ?? 0;
    public static IEnumerable<JsonObject> Rows(this JsonNode? node, string key) =>
        node?[key]?.AsArray().OfType<JsonObject>() ?? Enumerable.Empty<JsonObject>();
}
