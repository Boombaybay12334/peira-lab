"""Presses Alt+K on the X display, the way a person's keyboard would. Needs libXtst."""
import ctypes, time

x = ctypes.CDLL("libX11.so.6")
t = ctypes.CDLL("libXtst.so.6")
x.XOpenDisplay.restype = ctypes.c_void_p
x.XStringToKeysym.restype = ctypes.c_ulong
x.XKeysymToKeycode.argtypes = [ctypes.c_void_p, ctypes.c_ulong]
d = ctypes.c_void_p(x.XOpenDisplay(None))
t.XTestFakeMotionEvent(d, -1, 400, 400, 0)
code = lambda name: x.XKeysymToKeycode(d, x.XStringToKeysym(name))
for key, down in ((b"Alt_L", 1), (b"k", 1), (b"k", 0), (b"Alt_L", 0)):
    t.XTestFakeKeyEvent(d, code(key), down, 0)
    x.XFlush(d)
    time.sleep(0.05)
x.XSync(d, 0)
