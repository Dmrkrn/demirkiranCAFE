using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace DemirkiranAudio
{
    public enum AUDIOCLIENT_ACTIVATION_TYPE : uint
    {
        AUDIOCLIENT_ACTIVATION_TYPE_DEFAULT = 0,
        AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK = 1
    }

    public enum PROCESS_LOOPBACK_MODE : uint
    {
        PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE = 0,
        PROCESS_LOOPBACK_MODE_EXCLUDE_TARGET_PROCESS_TREE = 1
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS
    {
        public uint TargetProcessId;
        public PROCESS_LOOPBACK_MODE ProcessLoopbackMode;
    }

    [StructLayout(LayoutKind.Explicit)]
    public struct AUDIOCLIENT_ACTIVATION_PARAMS
    {
        [FieldOffset(0)]
        public AUDIOCLIENT_ACTIVATION_TYPE ActivationType;

        [FieldOffset(4)]
        public AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS ProcessLoopbackParams;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct PROPVARIANT_BLOB
    {
        public ushort vt;
        public ushort wReserved1;
        public ushort wReserved2;
        public ushort wReserved3;
        public uint cbSize;
        public IntPtr pBlobData;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct WAVEFORMATEX
    {
        public ushort wFormatTag;
        public ushort nChannels;
        public uint nSamplesPerSec;
        public uint nAvgBytesPerSec;
        public ushort nBlockAlign;
        public ushort wBitsPerSample;
        public ushort cbSize;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct PROCESSENTRY32W
    {
        public uint dwSize;
        public uint cntUsage;
        public uint th32ProcessID;
        public IntPtr th32DefaultHeapID;
        public uint th32ModuleID;
        public uint cntThreads;
        public uint th32ParentProcessID;
        public int pcPriClassBase;
        public uint dwFlags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)]
        public string szExeFile;
    }

    [ComImport]
    [Guid("94EA2B94-E9CC-49E0-C0FF-EE64CA8F5B90")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IAgileObject
    {
    }

    [ComImport]
    [Guid("72A22D78-CDE4-431D-B8CC-843A71199B6D")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IActivateAudioInterfaceAsyncOperation
    {
        [PreserveSig]
        int GetActivateResult(
            [MarshalAs(UnmanagedType.Error)] out int activateResult,
            [MarshalAs(UnmanagedType.IUnknown)] out object activatedInterface);
    }

    [ComImport]
    [Guid("41D949AB-9862-444A-80F6-C261334DA5EB")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IActivateAudioInterfaceCompletionHandler
    {
        void ActivateCompleted([In] IActivateAudioInterfaceAsyncOperation activateOperation);
    }

    [ComImport]
    [Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IAudioClient
    {
        [PreserveSig]
        int Initialize(
            int shareMode,
            uint streamFlags,
            long hnsBufferDuration,
            long hnsPeriodicity,
            IntPtr pFormat,
            IntPtr audioSessionGuid);

        [PreserveSig]
        int GetBufferSize(out uint pNumBufferFrames);

        [PreserveSig]
        int GetStreamLatency(out long phnsLatency);

        [PreserveSig]
        int GetCurrentPadding(out uint pNumPaddingFrames);

        [PreserveSig]
        int IsFormatSupported(
            int shareMode,
            IntPtr pFormat,
            out IntPtr ppClosestMatch);

        [PreserveSig]
        int GetMixFormat(out IntPtr ppDeviceFormat);

        [PreserveSig]
        int GetDevicePeriod(
            out long phnsDefaultDevicePeriod,
            out long phnsMinimumDevicePeriod);

        [PreserveSig]
        int Start();

        [PreserveSig]
        int Stop();

        [PreserveSig]
        int Reset();

        [PreserveSig]
        int SetEventHandle(IntPtr eventHandle);

        [PreserveSig]
        int GetService(
            [In] ref Guid riid,
            [MarshalAs(UnmanagedType.IUnknown)] out object ppv);
    }

    [ComImport]
    [Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IAudioCaptureClient
    {
        [PreserveSig]
        int GetBuffer(
            out IntPtr ppData,
            out uint pNumFramesToRead,
            out uint pdwFlags,
            out ulong pu64DevicePosition,
            out ulong pu64QPCPosition);

        [PreserveSig]
        int ReleaseBuffer(uint numFramesRead);

        [PreserveSig]
        int GetNextPacketSize(out uint pNumFramesInNextPacket);
    }

    [ComImport]
    [Guid("D666063F-1587-4E43-81F1-B948E807363F")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IMMDevice
    {
        [PreserveSig]
        int Activate(
            [In] ref Guid iid,
            uint dwClsCtx,
            IntPtr pActivationParams,
            [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
    }

    [ComImport]
    [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IMMDeviceEnumerator
    {
        [PreserveSig]
        int EnumAudioEndpoints(int dataFlow, uint dwStateMask, out IntPtr ppDevices);

        [PreserveSig]
        int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppEndpoint);
    }

    [ComImport]
    [Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    public class MMDeviceEnumeratorComObject
    {
    }

    [ComImport]
    [Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IAudioSessionManager2
    {
        [PreserveSig]
        int NotImplGetAudioSessionControl();

        [PreserveSig]
        int NotImplGetSimpleAudioVolume();

        [PreserveSig]
        int GetSessionEnumerator(out IAudioSessionEnumerator SessionEnum);
    }

    [ComImport]
    [Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IAudioSessionEnumerator
    {
        [PreserveSig]
        int GetCount(out int SessionCount);

        [PreserveSig]
        int GetSession(int SessionCount, [MarshalAs(UnmanagedType.IUnknown)] out object Session);
    }

    [ComImport]
    [Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IAudioSessionControl2
    {
        [PreserveSig]
        int GetState(out int pRetVal);

        [PreserveSig]
        int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);

        [PreserveSig]
        int SetDisplayName([MarshalAs(UnmanagedType.LPWStr)] string Value, [In] ref Guid EventContext);

        [PreserveSig]
        int GetIconPath([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);

        [PreserveSig]
        int SetIconPath([MarshalAs(UnmanagedType.LPWStr)] string Value, [In] ref Guid EventContext);

        [PreserveSig]
        int GetGroupingParam(out Guid pRetVal);

        [PreserveSig]
        int SetGroupingParam([In] ref Guid Override, [In] ref Guid EventContext);

        [PreserveSig]
        int RegisterAudioSessionNotification(IntPtr NewNotifications);

        [PreserveSig]
        int UnregisterAudioSessionNotification(IntPtr NewNotifications);

        [PreserveSig]
        int GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);

        [PreserveSig]
        int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);

        [PreserveSig]
        int GetProcessId(out uint pRetVal);

        [PreserveSig]
        int IsSystemSoundsSession();

        [PreserveSig]
        int SetDuckingPreference([MarshalAs(UnmanagedType.Bool)] bool optOut);
    }

    public class ActivationCompletionHandler : IActivateAudioInterfaceCompletionHandler, IAgileObject
    {
        private readonly ManualResetEvent _done = new ManualResetEvent(false);
        public int ActivateResult = unchecked((int)0x80004005);
        public IAudioClient AudioClient = null;

        public void ActivateCompleted(IActivateAudioInterfaceAsyncOperation activateOperation)
        {
            try
            {
                int hrResult;
                object activatedObj;
                int hrOp = activateOperation.GetActivateResult(out hrResult, out activatedObj);
                if (hrOp < 0)
                {
                    ActivateResult = hrOp;
                }
                else
                {
                    ActivateResult = hrResult;
                    if (hrResult >= 0 && activatedObj != null)
                    {
                        AudioClient = (IAudioClient)activatedObj;
                    }
                }
            }
            catch (Exception)
            {
                ActivateResult = unchecked((int)0x80004005);
            }
            finally
            {
                _done.Set();
            }
        }

        public bool Wait(int timeoutMs)
        {
            return _done.WaitOne(timeoutMs);
        }
    }

    internal static class NativeMethods
    {
        public const string VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK = @"VAD\Process_Loopback";
        public const ushort VT_BLOB = 65;

        public const int AUDCLNT_SHAREMODE_SHARED = 0;
        public const uint AUDCLNT_STREAMFLAGS_LOOPBACK = 0x00020000;
        public const uint AUDCLNT_STREAMFLAGS_EVENTCALLBACK = 0x00040000;
        public const uint AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM = 0x80000000;
        public const uint AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY = 0x08000000;
        public const uint AUDCLNT_BUFFERFLAGS_SILENT = 0x2;

        public const uint CLSCTX_ALL = 23;
        public const uint TH32CS_SNAPPROCESS = 0x00000002;
        public const uint SYNCHRONIZE = 0x00100000;
        public const uint WAIT_OBJECT_0 = 0x00000000;

        [DllImport("mmdevapi.dll", ExactSpelling = true, PreserveSig = true)]
        public static extern int ActivateAudioInterfaceAsync(
            [In, MarshalAs(UnmanagedType.LPWStr)] string deviceInterfacePath,
            [In] ref Guid riid,
            [In] IntPtr activationParams,
            [In] IActivateAudioInterfaceCompletionHandler completionHandler,
            out IActivateAudioInterfaceAsyncOperation activationOperation);

        [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        public static extern IntPtr CreateEventW(
            IntPtr lpEventAttributes,
            [MarshalAs(UnmanagedType.Bool)] bool bManualReset,
            [MarshalAs(UnmanagedType.Bool)] bool bInitialState,
            string lpName);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern uint WaitForSingleObject(IntPtr hHandle, uint dwMilliseconds);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern IntPtr OpenProcess(uint dwDesiredAccess, [MarshalAs(UnmanagedType.Bool)] bool bInheritHandle, uint dwProcessId);

        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool CloseHandle(IntPtr hObject);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern IntPtr CreateToolhelp32Snapshot(uint dwFlags, uint th32ProcessID);

        [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool Process32FirstW(IntPtr hSnapshot, ref PROCESSENTRY32W lppe);

        [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool Process32NextW(IntPtr hSnapshot, ref PROCESSENTRY32W lppe);
    }

    internal class ProcNode
    {
        public uint Pid;
        public uint ParentPid;
        public string ExeName;
    }

    internal class AudioAppEntry
    {
        public uint Pid;
        public string ProcessName;
        public string Title;
        public bool Active;
        public bool HasAudioSession;
    }

    internal static class Program
    {
        [MTAThread]
        static int Main(string[] args)
        {
            if (args.Length < 1)
            {
                Console.Error.WriteLine("ERR:Missing arguments");
                return 1;
            }

            string cmd = args[0].ToLowerInvariant();
            if (cmd == "list")
            {
                uint excludePid = 0;
                if (args.Length >= 2)
                {
                    uint.TryParse(args[1], out excludePid);
                }
                return RunListMode(excludePid);
            }
            if (cmd == "include")
            {
                if (args.Length < 2)
                {
                    Console.Error.WriteLine("ERR:Missing targetPid argument");
                    return 1;
                }
                uint targetPid;
                if (!uint.TryParse(args[1], out targetPid) || targetPid == 0)
                {
                    Console.Error.WriteLine("ERR:Invalid targetPid");
                    return 1;
                }
                uint parentPid = 0;
                if (args.Length >= 3)
                {
                    uint.TryParse(args[2], out parentPid);
                }
                return RunCapture(targetPid, PROCESS_LOOPBACK_MODE.PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE, parentPid);
            }

            uint legacyExcludePid;
            if (cmd == "exclude")
            {
                if (args.Length < 2 || !uint.TryParse(args[1], out legacyExcludePid) || legacyExcludePid == 0)
                {
                    Console.Error.WriteLine("ERR:Invalid excludePid");
                    return 1;
                }
            }
            else if (!uint.TryParse(args[0], out legacyExcludePid) || legacyExcludePid == 0)
            {
                Console.Error.WriteLine("ERR:Invalid excludePid");
                return 1;
            }

            return RunCapture(legacyExcludePid, PROCESS_LOOPBACK_MODE.PROCESS_LOOPBACK_MODE_EXCLUDE_TARGET_PROCESS_TREE, 0);
        }

        private static Dictionary<uint, ProcNode> BuildProcessMap()
        {
            Dictionary<uint, ProcNode> map = new Dictionary<uint, ProcNode>();
            IntPtr snap = NativeMethods.CreateToolhelp32Snapshot(NativeMethods.TH32CS_SNAPPROCESS, 0);
            if (snap == IntPtr.Zero || snap == new IntPtr(-1))
            {
                return map;
            }

            try
            {
                PROCESSENTRY32W entry = new PROCESSENTRY32W();
                entry.dwSize = (uint)Marshal.SizeOf(typeof(PROCESSENTRY32W));
                if (NativeMethods.Process32FirstW(snap, ref entry))
                {
                    do
                    {
                        ProcNode node = new ProcNode();
                        node.Pid = entry.th32ProcessID;
                        node.ParentPid = entry.th32ParentProcessID;
                        node.ExeName = entry.szExeFile ?? string.Empty;
                        map[node.Pid] = node;
                    }
                    while (NativeMethods.Process32NextW(snap, ref entry));
                }
            }
            finally
            {
                NativeMethods.CloseHandle(snap);
            }

            return map;
        }

        private static bool IsDescendantOf(uint pid, uint ancestorPid, Dictionary<uint, ProcNode> map)
        {
            if (ancestorPid == 0) return false;
            uint cur = pid;
            for (int depth = 0; depth < 16; depth++)
            {
                if (cur == ancestorPid) return true;
                ProcNode node;
                if (!map.TryGetValue(cur, out node)) break;
                if (node.ParentPid == 0 || node.ParentPid == cur) break;
                cur = node.ParentPid;
            }
            return false;
        }

        private static bool IsHelperSubprocess(string exeName)
        {
            if (string.IsNullOrEmpty(exeName)) return false;
            string low = exeName.ToLowerInvariant();
            return low == "msedgewebview2.exe"
                || low == "steamwebhelper.exe"
                || low == "qtwebengineprocess.exe"
                || low == "cefsharp.browsersubprocess.exe";
        }

        private static bool IsSystemOrShellExe(string exeName)
        {
            if (string.IsNullOrEmpty(exeName)) return true;
            string low = exeName.ToLowerInvariant();
            return low == "explorer.exe"
                || low == "svchost.exe"
                || low == "services.exe"
                || low == "wininit.exe"
                || low == "sihost.exe"
                || low == "runtimebroker.exe"
                || low == "applicationframehost.exe"
                || low == "cmd.exe"
                || low == "powershell.exe"
                || low == "pwsh.exe"
                || low == "windowsterminal.exe"
                || low == "conhost.exe"
                || low == "audiodg.exe"
                || low == "shellexperiencehost.exe"
                || low == "searchhost.exe"
                || low == "startmenuexperiencehost.exe"
                || low == "lockapp.exe"
                || low == "textinputhost.exe";
        }

        private static uint ResolveAppRootPid(uint pid, Dictionary<uint, ProcNode> map)
        {
            uint cur = pid;
            for (int depth = 0; depth < 12; depth++)
            {
                ProcNode node;
                if (!map.TryGetValue(cur, out node)) break;
                if (node.ParentPid == 0 || node.ParentPid == cur) break;

                ProcNode parent;
                if (!map.TryGetValue(node.ParentPid, out parent)) break;
                if (IsSystemOrShellExe(parent.ExeName)) break;

                bool sameExe = string.Equals(node.ExeName, parent.ExeName, StringComparison.OrdinalIgnoreCase);
                bool isHelper = IsHelperSubprocess(node.ExeName);
                if (!sameExe && !isHelper) break;

                cur = parent.Pid;
            }
            return cur;
        }

        private static string FriendlyExeTitle(string exeName)
        {
            if (string.IsNullOrEmpty(exeName)) return "Uygulama";
            string baseName = Path.GetFileNameWithoutExtension(exeName);
            string low = baseName.ToLowerInvariant();
            if (low == "chrome") return "Google Chrome";
            if (low == "msedge") return "Microsoft Edge";
            if (low == "opera" || low == "opera_gx") return "Opera";
            if (low == "firefox") return "Mozilla Firefox";
            if (low == "brave") return "Brave";
            if (low == "spotify") return "Spotify";
            if (low == "applemusic") return "Apple Music";
            if (low == "vlc") return "VLC Media Player";
            return baseName;
        }

        private static string EscapeJson(string s)
        {
            if (s == null) return string.Empty;
            StringBuilder sb = new StringBuilder(s.Length + 8);
            for (int i = 0; i < s.Length; i++)
            {
                char c = s[i];
                if (c == '\\') sb.Append("\\\\");
                else if (c == '"') sb.Append("\\\"");
                else if (c == '\b') sb.Append("\\b");
                else if (c == '\f') sb.Append("\\f");
                else if (c == '\n') sb.Append("\\n");
                else if (c == '\r') sb.Append("\\r");
                else if (c == '\t') sb.Append("\\t");
                else if (c < ' ') sb.Append(string.Format("\\u{0:X4}", (int)c));
                else sb.Append(c);
            }
            return sb.ToString();
        }

        private static int RunListMode(uint excludeElectronPid)
        {
            try
            {
                Console.OutputEncoding = Encoding.UTF8;
                Dictionary<uint, ProcNode> procMap = BuildProcessMap();
                Dictionary<uint, string> windowTitles = new Dictionary<uint, string>();

                Process[] procs = Process.GetProcesses();
                for (int i = 0; i < procs.Length; i++)
                {
                    Process p = procs[i];
                    try
                    {
                        uint pid = (uint)p.Id;
                        if (p.MainWindowHandle != IntPtr.Zero)
                        {
                            string title = p.MainWindowTitle;
                            if (!string.IsNullOrEmpty(title))
                            {
                                windowTitles[pid] = title.Trim();
                            }
                        }
                    }
                    catch { }
                    finally
                    {
                        try { p.Dispose(); } catch { }
                    }
                }

                Dictionary<uint, AudioAppEntry> results = new Dictionary<uint, AudioAppEntry>();
                uint selfPid = (uint)Process.GetCurrentProcess().Id;

                IMMDeviceEnumerator enumerator = null;
                IMMDevice defaultDevice = null;
                object sessionMgrObj = null;
                IAudioSessionManager2 sessionMgr = null;
                IAudioSessionEnumerator sessionEnum = null;

                try
                {
                    enumerator = (IMMDeviceEnumerator)new MMDeviceEnumeratorComObject();
                    int hr = enumerator.GetDefaultAudioEndpoint(0, 0, out defaultDevice); // eRender, eConsole
                    if (hr >= 0 && defaultDevice != null)
                    {
                        Guid iidMgr2 = new Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F");
                        hr = defaultDevice.Activate(ref iidMgr2, NativeMethods.CLSCTX_ALL, IntPtr.Zero, out sessionMgrObj);
                        if (hr >= 0 && sessionMgrObj != null)
                        {
                            sessionMgr = (IAudioSessionManager2)sessionMgrObj;
                            hr = sessionMgr.GetSessionEnumerator(out sessionEnum);
                            if (hr >= 0 && sessionEnum != null)
                            {
                                int count = 0;
                                if (sessionEnum.GetCount(out count) >= 0)
                                {
                                    for (int i = 0; i < count; i++)
                                    {
                                        object sessionObj = null;
                                        try
                                        {
                                            if (sessionEnum.GetSession(i, out sessionObj) < 0 || sessionObj == null) continue;
                                            IAudioSessionControl2 s2 = sessionObj as IAudioSessionControl2;
                                            if (s2 == null) continue;

                                            if (s2.IsSystemSoundsSession() == 0) continue; // S_OK == 0 means system sounds

                                            int state = 0;
                                            s2.GetState(out state);
                                            if (state == 2) continue; // AudioSessionStateExpired

                                            uint rawPid = 0;
                                            if (s2.GetProcessId(out rawPid) < 0 || rawPid == 0 || rawPid == 4) continue;
                                            if (rawPid == selfPid || IsDescendantOf(rawPid, excludeElectronPid, procMap)) continue;

                                            uint rootPid = ResolveAppRootPid(rawPid, procMap);
                                            if (rootPid == selfPid || IsDescendantOf(rootPid, excludeElectronPid, procMap)) continue;

                                            ProcNode rootNode = null;
                                            procMap.TryGetValue(rootPid, out rootNode);
                                            string exeName = rootNode != null ? rootNode.ExeName : string.Empty;
                                            if (string.IsNullOrEmpty(exeName) || IsSystemOrShellExe(exeName)) continue;
                                            string exeLow = exeName.ToLowerInvariant();
                                            if (exeLow == "demirkirancafe.exe" || exeLow == "audioloopback.exe") continue;

                                            string winTitle = null;
                                            if (!windowTitles.TryGetValue(rootPid, out winTitle) || string.IsNullOrEmpty(winTitle))
                                            {
                                                windowTitles.TryGetValue(rawPid, out winTitle);
                                            }
                                            if (string.IsNullOrEmpty(winTitle))
                                            {
                                                string disp = null;
                                                try { s2.GetDisplayName(out disp); } catch { }
                                                if (!string.IsNullOrEmpty(disp) && !disp.StartsWith("@"))
                                                {
                                                    winTitle = disp.Trim();
                                                }
                                            }

                                            string labelTitle = !string.IsNullOrEmpty(winTitle) ? winTitle : FriendlyExeTitle(exeName);
                                            bool isActive = (state == 1);

                                            AudioAppEntry existing;
                                            if (results.TryGetValue(rootPid, out existing))
                                            {
                                                if (isActive) existing.Active = true;
                                                if (!string.IsNullOrEmpty(winTitle) && existing.Title == FriendlyExeTitle(exeName))
                                                {
                                                    existing.Title = winTitle;
                                                }
                                            }
                                            else
                                            {
                                                AudioAppEntry entry = new AudioAppEntry();
                                                entry.Pid = rootPid;
                                                entry.ProcessName = exeName;
                                                entry.Title = labelTitle;
                                                entry.Active = isActive;
                                                entry.HasAudioSession = true;
                                                results[rootPid] = entry;
                                            }
                                        }
                                        catch { }
                                        finally
                                        {
                                            if (sessionObj != null)
                                            {
                                                try { Marshal.ReleaseComObject(sessionObj); } catch { }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                finally
                {
                    if (sessionEnum != null) try { Marshal.ReleaseComObject(sessionEnum); } catch { }
                    if (sessionMgr != null) try { Marshal.ReleaseComObject(sessionMgr); } catch { }
                    if (defaultDevice != null) try { Marshal.ReleaseComObject(defaultDevice); } catch { }
                    if (enumerator != null) try { Marshal.ReleaseComObject(enumerator); } catch { }
                }

                // Also add windowed desktop apps not yet listed (so user can attach before hitting play)
                foreach (KeyValuePair<uint, string> kv in windowTitles)
                {
                    uint winPid = kv.Key;
                    if (winPid == selfPid || IsDescendantOf(winPid, excludeElectronPid, procMap)) continue;
                    uint rootPid = ResolveAppRootPid(winPid, procMap);
                    if (rootPid == selfPid || IsDescendantOf(rootPid, excludeElectronPid, procMap)) continue;
                    if (results.ContainsKey(rootPid)) continue;

                    ProcNode node = null;
                    procMap.TryGetValue(rootPid, out node);
                    string exeName = node != null ? node.ExeName : string.Empty;
                    if (string.IsNullOrEmpty(exeName) || IsSystemOrShellExe(exeName)) continue;
                    string exeLow = exeName.ToLowerInvariant();
                    if (exeLow == "demirkirancafe.exe" || exeLow == "audioloopback.exe") continue;

                    AudioAppEntry entry = new AudioAppEntry();
                    entry.Pid = rootPid;
                    entry.ProcessName = exeName;
                    entry.Title = kv.Value;
                    entry.Active = false;
                    entry.HasAudioSession = false;
                    results[rootPid] = entry;
                }

                List<AudioAppEntry> sorted = new List<AudioAppEntry>(results.Values);
                sorted.Sort(delegate (AudioAppEntry a, AudioAppEntry b)
                {
                    if (a.Active != b.Active) return a.Active ? -1 : 1;
                    if (a.HasAudioSession != b.HasAudioSession) return a.HasAudioSession ? -1 : 1;
                    return string.Compare(a.Title, b.Title, StringComparison.OrdinalIgnoreCase);
                });

                StringBuilder json = new StringBuilder();
                json.Append('[');
                for (int i = 0; i < sorted.Count; i++)
                {
                    AudioAppEntry e = sorted[i];
                    if (i > 0) json.Append(',');
                    json.Append("{\"pid\":");
                    json.Append(e.Pid);
                    json.Append(",\"processName\":\"");
                    json.Append(EscapeJson(e.ProcessName));
                    json.Append("\",\"title\":\"");
                    json.Append(EscapeJson(e.Title));
                    json.Append("\",\"active\":");
                    json.Append(e.Active ? "true" : "false");
                    json.Append(",\"hasAudioSession\":");
                    json.Append(e.HasAudioSession ? "true" : "false");
                    json.Append('}');
                }
                json.Append(']');
                Console.WriteLine(json.ToString());
                return 0;
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine("ERR:ListException " + ex.Message);
                return 98;
            }
        }

        private static int RunCapture(uint targetPid, PROCESS_LOOPBACK_MODE mode, uint parentElectronPid)
        {
            IntPtr pActivationParams = IntPtr.Zero;
            IntPtr pPropVariant = IntPtr.Zero;
            IntPtr pFormat = IntPtr.Zero;
            IntPtr hSampleEvent = IntPtr.Zero;
            IntPtr hTargetProc = IntPtr.Zero;
            IntPtr hParentProc = IntPtr.Zero;
            IAudioClient audioClient = null;
            IAudioCaptureClient captureClient = null;

            try
            {
                hTargetProc = NativeMethods.OpenProcess(NativeMethods.SYNCHRONIZE, false, targetPid);
                if (mode == PROCESS_LOOPBACK_MODE.PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE)
                {
                    if (hTargetProc == IntPtr.Zero || NativeMethods.WaitForSingleObject(hTargetProc, 0) == NativeMethods.WAIT_OBJECT_0)
                    {
                        Console.Error.WriteLine("ERR:TargetProcessExited");
                        return 10;
                    }
                    if (parentElectronPid > 0)
                    {
                        hParentProc = NativeMethods.OpenProcess(NativeMethods.SYNCHRONIZE, false, parentElectronPid);
                    }
                }

                AUDIOCLIENT_ACTIVATION_PARAMS actParams = new AUDIOCLIENT_ACTIVATION_PARAMS();
                actParams.ActivationType = AUDIOCLIENT_ACTIVATION_TYPE.AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK;
                actParams.ProcessLoopbackParams.TargetProcessId = targetPid;
                actParams.ProcessLoopbackParams.ProcessLoopbackMode = mode;

                int actSize = Marshal.SizeOf(typeof(AUDIOCLIENT_ACTIVATION_PARAMS));
                pActivationParams = Marshal.AllocHGlobal(actSize);
                Marshal.StructureToPtr(actParams, pActivationParams, false);

                PROPVARIANT_BLOB pv = new PROPVARIANT_BLOB();
                pv.vt = NativeMethods.VT_BLOB;
                pv.cbSize = (uint)actSize;
                pv.pBlobData = pActivationParams;

                pPropVariant = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(PROPVARIANT_BLOB)));
                Marshal.StructureToPtr(pv, pPropVariant, false);

                Guid iidAudioClient = new Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2");
                ActivationCompletionHandler handler = new ActivationCompletionHandler();
                IActivateAudioInterfaceAsyncOperation asyncOp;

                int hr = NativeMethods.ActivateAudioInterfaceAsync(
                    NativeMethods.VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK,
                    ref iidAudioClient,
                    pPropVariant,
                    handler,
                    out asyncOp);

                if (hr < 0)
                {
                    Console.Error.WriteLine("ERR:ActivateAudioInterfaceAsync hr=0x" + hr.ToString("X8"));
                    return 2;
                }

                if (!handler.Wait(5000))
                {
                    Console.Error.WriteLine("ERR:ActivateCompleted timeout");
                    return 3;
                }

                if (handler.ActivateResult < 0 || handler.AudioClient == null)
                {
                    Console.Error.WriteLine("ERR:ActivateResult hr=0x" + handler.ActivateResult.ToString("X8"));
                    return 4;
                }

                audioClient = handler.AudioClient;

                WAVEFORMATEX fmt = new WAVEFORMATEX();
                fmt.wFormatTag = 3; // WAVE_FORMAT_IEEE_FLOAT
                fmt.nChannels = 2;
                fmt.nSamplesPerSec = 48000;
                fmt.wBitsPerSample = 32;
                fmt.nBlockAlign = 8;
                fmt.nAvgBytesPerSec = 384000;
                fmt.cbSize = 0;

                pFormat = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(WAVEFORMATEX)));
                Marshal.StructureToPtr(fmt, pFormat, false);

                uint flags = NativeMethods.AUDCLNT_STREAMFLAGS_LOOPBACK
                    | NativeMethods.AUDCLNT_STREAMFLAGS_EVENTCALLBACK
                    | NativeMethods.AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM
                    | NativeMethods.AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY;

                hr = audioClient.Initialize(
                    NativeMethods.AUDCLNT_SHAREMODE_SHARED,
                    flags,
                    200000, // 20ms in 100ns units
                    0,
                    pFormat,
                    IntPtr.Zero);

                if (hr < 0)
                {
                    Console.Error.WriteLine("ERR:Initialize hr=0x" + hr.ToString("X8"));
                    return 5;
                }

                hSampleEvent = NativeMethods.CreateEventW(IntPtr.Zero, false, false, null);
                if (hSampleEvent == IntPtr.Zero)
                {
                    Console.Error.WriteLine("ERR:CreateEventW failed");
                    return 6;
                }

                hr = audioClient.SetEventHandle(hSampleEvent);
                if (hr < 0)
                {
                    Console.Error.WriteLine("ERR:SetEventHandle hr=0x" + hr.ToString("X8"));
                    return 7;
                }

                Guid iidCaptureClient = new Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317");
                object captureObj;
                hr = audioClient.GetService(ref iidCaptureClient, out captureObj);
                if (hr < 0 || captureObj == null)
                {
                    Console.Error.WriteLine("ERR:GetService hr=0x" + hr.ToString("X8"));
                    return 8;
                }
                captureClient = (IAudioCaptureClient)captureObj;

                hr = audioClient.Start();
                if (hr < 0)
                {
                    Console.Error.WriteLine("ERR:Start hr=0x" + hr.ToString("X8"));
                    return 9;
                }

                Console.Error.WriteLine("READY");
                Console.Error.Flush();

                Stream stdout = Console.OpenStandardOutput();
                byte[] buffer = new byte[48000 * 8];
                int iter = 0;

                while (true)
                {
                    NativeMethods.WaitForSingleObject(hSampleEvent, 50);

                    iter++;
                    if (iter % 10 == 0)
                    {
                        if (hTargetProc != IntPtr.Zero && NativeMethods.WaitForSingleObject(hTargetProc, 0) == NativeMethods.WAIT_OBJECT_0)
                        {
                            break;
                        }
                        if (hParentProc != IntPtr.Zero && NativeMethods.WaitForSingleObject(hParentProc, 0) == NativeMethods.WAIT_OBJECT_0)
                        {
                            break;
                        }
                    }

                    uint packetLength = 0;
                    int qHr = captureClient.GetNextPacketSize(out packetLength);
                    if (qHr < 0)
                    {
                        break;
                    }

                    while (packetLength > 0)
                    {
                        IntPtr pData;
                        uint numFrames;
                        uint bufFlags;
                        ulong devPos;
                        ulong qpcPos;

                        int gHr = captureClient.GetBuffer(out pData, out numFrames, out bufFlags, out devPos, out qpcPos);
                        if (gHr < 0)
                        {
                            packetLength = 0;
                            break;
                        }

                        int byteCount = (int)numFrames * 8;
                        if (byteCount > 0)
                        {
                            if (byteCount > buffer.Length)
                            {
                                buffer = new byte[byteCount];
                            }

                            if ((bufFlags & NativeMethods.AUDCLNT_BUFFERFLAGS_SILENT) != 0 || pData == IntPtr.Zero)
                            {
                                Array.Clear(buffer, 0, byteCount);
                            }
                            else
                            {
                                Marshal.Copy(pData, buffer, 0, byteCount);
                            }

                            try
                            {
                                stdout.Write(buffer, 0, byteCount);
                                stdout.Flush();
                            }
                            catch (IOException)
                            {
                                captureClient.ReleaseBuffer(numFrames);
                                return 0;
                            }
                        }

                        captureClient.ReleaseBuffer(numFrames);

                        qHr = captureClient.GetNextPacketSize(out packetLength);
                        if (qHr < 0)
                        {
                            break;
                        }
                    }
                }

                audioClient.Stop();
                return 0;
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine("ERR:Exception " + ex.Message);
                return 99;
            }
            finally
            {
                if (audioClient != null)
                {
                    try { audioClient.Stop(); } catch { }
                    Marshal.ReleaseComObject(audioClient);
                }
                if (captureClient != null)
                {
                    Marshal.ReleaseComObject(captureClient);
                }
                if (hSampleEvent != IntPtr.Zero) NativeMethods.CloseHandle(hSampleEvent);
                if (hTargetProc != IntPtr.Zero) NativeMethods.CloseHandle(hTargetProc);
                if (hParentProc != IntPtr.Zero) NativeMethods.CloseHandle(hParentProc);
                if (pFormat != IntPtr.Zero) Marshal.FreeHGlobal(pFormat);
                if (pPropVariant != IntPtr.Zero) Marshal.FreeHGlobal(pPropVariant);
                if (pActivationParams != IntPtr.Zero) Marshal.FreeHGlobal(pActivationParams);
            }
        }
    }
}
