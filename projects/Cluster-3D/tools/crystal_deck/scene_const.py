"""Shared camera and layout constants for the Crystal Deck renders."""
# Shared camera / layout constants. Panel is 1920x646 (car strip below).
W,H=1920,646
F=1400.0          # focal length, px
YH=300.0          # terrain horizon row
CAMH=0.57         # camera height, 1 unit = 100 m
import numpy as np
def road_x(z):
    """Highway centre line (world x) as a function of depth z. Mirrored in GLSL."""
    z=np.asarray(z,float)
    a=np.clip((z-8.0)/14.0,0,1); a=a*a*(3-2*a)
    b=np.clip((z-26.0)/60.0,0,1); b=b*b*(3-2*b)
    return -0.98*a+5.2*b
def cross_z(x):
    return 7.6-0.62*np.asarray(x,float)**2
def proj(x,y,z):
    return W/2+F*x/z, YH+F*(CAMH-y)/z
