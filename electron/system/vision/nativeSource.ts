/**
 * The C# half of the native helper, compiled once by PowerShell's Add-Type.
 *
 * Why this shape rather than a native Node module: npm here blocks install
 * scripts, and every native addon (koffi, robotjs, nut-js) either needs one or
 * ships prebuilt binaries per Electron ABI. Windows already carries a C#
 * compiler and the whole of user32/GDI behind PowerShell, so the helper is
 * plain text compiled on the user's machine on first use and cached as a DLL
 * keyed by the hash of this source. No dependency, nothing to approve.
 *
 * Kept to C# 5 on purpose: Windows PowerShell 5.1's Add-Type uses the .NET
 * Framework CodeDom compiler, which rejects string interpolation, expression
 * bodies and `out var`. Anything newer fails to compile on a stock machine.
 *
 * The protocol is one line in, one line out: `<id> <op> <args...>` answered by
 * `<id> ok <payload>` or `<id> err <message>`. Payloads are ASCII (numbers and
 * base64) so neither side has to care about console code pages.
 *
 * Every coordinate is in physical screen pixels. The process declares itself
 * per-monitor DPI aware before touching a window, so a 150%-scaled desktop does
 * not hand back virtualised rectangles that are two thirds of the real size —
 * capture, window rectangles and the cursor all have to agree on one space or
 * a click lands a third of the way off its button.
 */
export const NATIVE_CS = String.raw`
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace KryptVision {
  public static class Host {
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
    [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
    [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Explicit)] public struct InputUnion { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
    [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public InputUnion u; }
    public delegate bool EnumProc(IntPtr h, IntPtr l);

    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr l);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowTextW(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] static extern int GetWindowTextLengthW(IntPtr h);
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr h, ref POINT p);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
    [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] inputs, int size);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr v);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int val, int size);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT p);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint flags);

    // A suspended store app, a window on another virtual desktop: "visible"
    // to IsWindowVisible, drawn nowhere. Capturing its rectangle captures
    // whatever happens to be there instead.
    static bool Cloaked(IntPtr h) {
      int v = 0;
      try { DwmGetWindowAttribute(h, 14, out v, 4); } catch { }
      return v != 0;
    }

    const uint INPUT_MOUSE = 0, INPUT_KEYBOARD = 1;
    const uint LEFTDOWN = 0x0002, LEFTUP = 0x0004;
    const uint KEYUP = 0x0002, UNICODE = 0x0004;

    static Random rng = new Random();

    public static void Run() {
      try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { try { SetProcessDPIAware(); } catch { } }
      TextReader input = Console.In;
      TextWriter output = Console.Out;
      output.Write("ready\n");
      output.Flush();
      string line;
      while ((line = input.ReadLine()) != null) {
        line = line.Trim();
        if (line.Length == 0) continue;
        string[] p = line.Split(' ');
        string id = p[0];
        string reply;
        try {
          reply = id + " ok " + Handle(p);
        } catch (Exception e) {
          reply = id + " err " + e.Message.Replace("\r", " ").Replace("\n", " ");
        }
        output.Write(reply + "\n");
        output.Flush();
      }
    }

    static int I(string s) { return int.Parse(s, System.Globalization.CultureInfo.InvariantCulture); }

    static string Handle(string[] p) {
      string op = p.Length > 1 ? p[1] : "";
      switch (op) {
        case "ping": return "pong";
        case "windows": return Windows();
        case "rect": return ClientRect(new IntPtr(long.Parse(p[2])));
        case "grab": return Grab(p);
        case "png": return Png(I(p[2]), I(p[3]), I(p[4]), I(p[5]));
        case "glide": Glide(I(p[2]), I(p[3]), I(p[4])); return "";
        case "click": Click(I(p[2]), I(p[3]), I(p[4])); return "";
        case "type": TypeText(I(p[2]), Encoding.UTF8.GetString(Convert.FromBase64String(p[3]))); return "";
        case "key": Key(p[2]); return "";
        case "focus": SetForegroundWindow(new IntPtr(long.Parse(p[2]))); return "";
        case "fg": return GetForegroundWindow().ToInt64().ToString();
        case "hit": return Hit(p);
        case "cursor": { POINT c; GetCursorPos(out c); return c.X + "," + c.Y; }
        default: throw new Exception("unknown op " + op);
      }
    }

    static string Windows() {
      List<string> rows = new List<string>();
      EnumWindows(delegate (IntPtr h, IntPtr l) {
        if (!IsWindowVisible(h) || IsIconic(h) || Cloaked(h)) return true;
        int len = GetWindowTextLengthW(h);
        if (len <= 0) return true;
        StringBuilder sb = new StringBuilder(len + 1);
        GetWindowTextW(h, sb, sb.Capacity);
        RECT r; if (!GetClientRect(h, out r)) return true;
        int w = r.Right - r.Left, ht = r.Bottom - r.Top;
        if (w < 200 || ht < 150) return true;
        POINT o = new POINT(); ClientToScreen(h, ref o);
        string title = Convert.ToBase64String(Encoding.UTF8.GetBytes(sb.ToString()));
        rows.Add(h.ToInt64() + "," + o.X + "," + o.Y + "," + w + "," + ht + "," + title);
        return true;
      }, IntPtr.Zero);
      return string.Join(";", rows.ToArray());
    }

    static string ClientRect(IntPtr h) {
      if (!IsWindow(h)) throw new Exception("window is gone");
      if (IsIconic(h)) throw new Exception("window is minimised");
      if (Cloaked(h)) throw new Exception("window is hidden (suspended, or on another desktop)");
      RECT r; if (!GetClientRect(h, out r)) throw new Exception("no client rect");
      POINT o = new POINT(); ClientToScreen(h, ref o);
      return o.X + "," + o.Y + "," + (r.Right - r.Left) + "," + (r.Bottom - r.Top);
    }

    // grab <n> x y w h ... : one screen copy of the union, then each rect's
    // BGRA rows cut out of it, concatenated in order. One copy, not n, so every
    // region comes from the same instant.
    static string Grab(string[] p) {
      int n = I(p[2]);
      int[] xs = new int[n], ys = new int[n], ws = new int[n], hs = new int[n];
      int ux0 = int.MaxValue, uy0 = int.MaxValue, ux1 = int.MinValue, uy1 = int.MinValue;
      int total = 0;
      for (int i = 0; i < n; i++) {
        xs[i] = I(p[3 + i * 4]); ys[i] = I(p[4 + i * 4]); ws[i] = Math.Max(1, I(p[5 + i * 4])); hs[i] = Math.Max(1, I(p[6 + i * 4]));
        ux0 = Math.Min(ux0, xs[i]); uy0 = Math.Min(uy0, ys[i]);
        ux1 = Math.Max(ux1, xs[i] + ws[i]); uy1 = Math.Max(uy1, ys[i] + hs[i]);
        total += ws[i] * hs[i] * 4;
      }
      int uw = ux1 - ux0, uh = uy1 - uy0;
      byte[] outBytes = new byte[total];
      using (Bitmap bmp = new Bitmap(uw, uh, PixelFormat.Format32bppArgb)) {
        using (Graphics g = Graphics.FromImage(bmp)) {
          g.CopyFromScreen(ux0, uy0, 0, 0, new Size(uw, uh), CopyPixelOperation.SourceCopy);
        }
        BitmapData d = bmp.LockBits(new Rectangle(0, 0, uw, uh), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        try {
          int off = 0;
          for (int i = 0; i < n; i++) {
            int rx = xs[i] - ux0, ry = ys[i] - uy0;
            for (int row = 0; row < hs[i]; row++) {
              IntPtr src = new IntPtr(d.Scan0.ToInt64() + (long)(ry + row) * d.Stride + (long)rx * 4);
              Marshal.Copy(src, outBytes, off, ws[i] * 4);
              off += ws[i] * 4;
            }
          }
        } finally { bmp.UnlockBits(d); }
      }
      return Convert.ToBase64String(outBytes);
    }

    // hit <hwnd> <n> x y ... : for each screen point, is this window the one
    // actually on top there? Screen capture reads whatever is drawn, and a
    // click lands on whatever is on top, so both need the answer to be yes.
    static string Hit(string[] p) {
      IntPtr want = new IntPtr(long.Parse(p[2]));
      int n = I(p[3]);
      StringBuilder sb = new StringBuilder(n);
      for (int i = 0; i < n; i++) {
        POINT pt = new POINT(); pt.X = I(p[4 + i * 2]); pt.Y = I(p[5 + i * 2]);
        IntPtr at = WindowFromPoint(pt);
        IntPtr top = at == IntPtr.Zero ? IntPtr.Zero : GetAncestor(at, 2);
        sb.Append(top == want ? '1' : '0');
      }
      return sb.ToString();
    }

    static string Png(int x, int y, int w, int h) {
      using (Bitmap bmp = new Bitmap(w, h, PixelFormat.Format32bppArgb)) {
        using (Graphics g = Graphics.FromImage(bmp)) {
          g.CopyFromScreen(x, y, 0, 0, new Size(w, h), CopyPixelOperation.SourceCopy);
        }
        using (MemoryStream ms = new MemoryStream()) {
          bmp.Save(ms, ImageFormat.Png);
          return Convert.ToBase64String(ms.ToArray());
        }
      }
    }

    // A cursor that teleports is the most machine-like thing a mouse can do.
    // Eased travel along a slightly bowed path, a step every ~8ms.
    static void Glide(int x, int y, int ms) {
      POINT c; GetCursorPos(out c);
      if (ms <= 0) { SetCursorPos(x, y); return; }
      int steps = Math.Max(2, ms / 8);
      double dx = x - c.X, dy = y - c.Y;
      double bow = (rng.NextDouble() - 0.5) * 0.25;
      for (int i = 1; i <= steps; i++) {
        double t = (double)i / steps;
        double e = t < 0.5 ? 2 * t * t : 1 - Math.Pow(-2 * t + 2, 2) / 2;
        double arc = Math.Sin(Math.PI * t) * bow;
        int px = (int)Math.Round(c.X + dx * e - dy * arc);
        int py = (int)Math.Round(c.Y + dy * e + dx * arc);
        SetCursorPos(px, py);
        Thread.Sleep(Math.Max(1, ms / steps));
      }
      SetCursorPos(x, y);
    }

    static void Mouse(uint flags) {
      INPUT[] a = new INPUT[1];
      a[0].type = INPUT_MOUSE;
      a[0].u.mi.dwFlags = flags;
      SendInput(1, a, Marshal.SizeOf(typeof(INPUT)));
    }

    static void Click(int x, int y, int holdMs) {
      SetCursorPos(x, y);
      Thread.Sleep(5);
      Mouse(LEFTDOWN);
      Thread.Sleep(Math.Max(10, holdMs));
      Mouse(LEFTUP);
    }

    static void KeyEvent(ushort vk, ushort scan, uint flags) {
      INPUT[] a = new INPUT[1];
      a[0].type = INPUT_KEYBOARD;
      a[0].u.ki.wVk = vk;
      a[0].u.ki.wScan = scan;
      a[0].u.ki.dwFlags = flags;
      SendInput(1, a, Marshal.SizeOf(typeof(INPUT)));
    }

    static void TypeText(int delayMs, string text) {
      foreach (char ch in text) {
        KeyEvent(0, ch, UNICODE);
        Thread.Sleep(8 + rng.Next(0, 12));
        KeyEvent(0, ch, UNICODE | KEYUP);
        Thread.Sleep(Math.Max(0, delayMs));
      }
    }

    static ushort Vk(string name) {
      switch (name) {
        case "ctrl": return 0x11;
        case "shift": return 0x10;
        case "alt": return 0x12;
        case "backspace": return 0x08;
        case "enter": return 0x0D;
        case "tab": return 0x09;
        case "escape": return 0x1B;
        case "delete": return 0x2E;
        case "home": return 0x24;
        case "end": return 0x23;
        default:
          if (name.Length == 1) return (ushort)char.ToUpperInvariant(name[0]);
          throw new Exception("unknown key " + name);
      }
    }

    // key ctrl+a : modifiers down in order, the key, then everything up in reverse.
    static void Key(string combo) {
      string[] parts = combo.ToLowerInvariant().Split('+');
      ushort[] vks = new ushort[parts.Length];
      for (int i = 0; i < parts.Length; i++) vks[i] = Vk(parts[i]);
      for (int i = 0; i < vks.Length; i++) { KeyEvent(vks[i], 0, 0); Thread.Sleep(12); }
      for (int i = vks.Length - 1; i >= 0; i--) { KeyEvent(vks[i], 0, KEYUP); Thread.Sleep(8); }
    }
  }
}
`;
