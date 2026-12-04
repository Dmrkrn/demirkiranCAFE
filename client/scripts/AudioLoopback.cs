using System;
using System.IO;
using System.Runtime.InteropServices;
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
    }

    internal static class Program
    {
        [MTAThread]
        static int Main(string[] args)
        {
            if (args.Length < 1)
            {
                Console.Error.WriteLine("ERR:Missing excludePid argument");
                return 1;
            }

            uint excludePid;
            if (!uint.TryParse(args[0], out excludePid) || excludePid == 0)
            {
                Console.Error.WriteLine("ERR:Invalid excludePid");
                return 1;
            }

            IntPtr pActivationParams = IntPtr.Zero;
            IntPtr pPropVariant = IntPtr.Zero;
            IntPtr pFormat = IntPtr.Zero;
            IntPtr hSampleEvent = IntPtr.Zero;
            IntPtr hParentProc = IntPtr.Zero;
            IAudioClient audioClient = null;
            IAudioCaptureClient captureClient = null;

            try
            {
                hParentProc = NativeMethods.OpenProcess(NativeMethods.SYNCHRONIZE, false, excludePid);

                AUDIOCLIENT_ACTIVATION_PARAMS actParams = new AUDIOCLIENT_ACTIVATION_PARAMS();
                actParams.ActivationType = AUDIOCLIENT_ACTIVATION_TYPE.AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK;
                actParams.ProcessLoopbackParams.TargetProcessId = excludePid;
                actParams.ProcessLoopbackParams.ProcessLoopbackMode = PROCESS_LOOPBACK_MODE.PROCESS_LOOPBACK_MODE_EXCLUDE_TARGET_PROCESS_TREE;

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
                    if (hParentProc != IntPtr.Zero && (iter % 10 == 0))
                    {
                        if (NativeMethods.WaitForSingleObject(hParentProc, 0) == NativeMethods.WAIT_OBJECT_0)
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
                if (hParentProc != IntPtr.Zero) NativeMethods.CloseHandle(hParentProc);
                if (pFormat != IntPtr.Zero) Marshal.FreeHGlobal(pFormat);
                if (pPropVariant != IntPtr.Zero) Marshal.FreeHGlobal(pPropVariant);
                if (pActivationParams != IntPtr.Zero) Marshal.FreeHGlobal(pActivationParams);
            }
        }
    }
}
