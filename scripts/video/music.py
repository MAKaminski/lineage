# Self-generated music bed (no samples): pad + arpeggio + soft kick/hat. 44.1 kHz stereo WAV.
import numpy as np, wave, sys
SR=44100; BPM=96; beat=60/BPM; bar=4*beat
dur=float(sys.argv[1]); N=int(SR*dur); t=np.arange(N)/SR
L=np.zeros(N); R=np.zeros(N)
def hz(m): return 440*2**((m-69)/12)
prog=[[48,55,60,64,67],[43,50,59,62,67],[45,52,57,60,64],[41,48,57,60,65]]  # C G Am F (voiced)
arp=[[72,76,79,84],[71,74,79,83],[69,72,76,81],[69,72,77,81]]
def add(sig,start,pan=0.0,gain=1.0):
    s=int(start*SR); e=min(N,s+len(sig))
    if e<=s: return
    L[s:e]+=sig[:e-s]*gain*(1-pan)/1; R[s:e]+=sig[:e-s]*gain*(1+pan)/1
nbars=int(np.ceil(dur/bar))
for b in range(nbars):
    ch=prog[b%4]; st=b*bar; n=int(bar*SR*1.15); tt=np.arange(n)/SR
    env=np.minimum(1,tt/0.6)*np.exp(-tt/3.5)
    pad=sum(np.sin(2*np.pi*hz(m)*tt*(1+d))+0.35*np.sin(4*np.pi*hz(m)*tt) for m in ch for d in (-0.0015,0.0015))
    add(pad*env*0.035,st,pan=0.0)
    bass=np.sin(2*np.pi*hz(ch[0]-12)*tt)*np.minimum(1,tt/0.02)*np.exp(-tt/1.2)
    add(bass*0.16,st)
    if b>=1:  # arp from bar 2
        for i in range(8):
            m=arp[b%4][i%4]; nn=int(0.6*SR); t2=np.arange(nn)/SR
            pl=(np.sin(2*np.pi*hz(m)*t2)+0.3*np.sin(4*np.pi*hz(m)*t2))*np.exp(-t2/0.18)*np.minimum(1,t2/0.004)
            add(pl*0.05,st+i*beat/2,pan=(0.35 if i%2 else -0.35))
    if b>=2:  # drums from bar 3
        for i in range(4):
            if i in (0,2):
                nk=int(0.35*SR); tk=np.arange(nk)/SR
                f=50+90*np.exp(-tk/0.03); kick=np.sin(2*np.pi*np.cumsum(f)/SR)*np.exp(-tk/0.12)
                add(kick*0.22,st+i*beat)
            for h in (0.5,):
                nh=int(0.05*SR); hat=np.random.default_rng(b*8+i).standard_normal(nh)*np.exp(-np.arange(nh)/SR/0.012)
                hat=np.diff(hat,prepend=0)
                add(hat*0.02,st+(i+h)*beat,pan=0.2)
fade=np.ones(N); fi=int(1.5*SR); fo=int(3.0*SR)
fade[:fi]=np.linspace(0,1,fi); fade[-fo:]=np.linspace(1,0,fo)
out=np.stack([L*fade,R*fade],1); out/=np.max(np.abs(out))*1.12
with wave.open('music.wav','wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((out*32767).astype('<i2').tobytes())
print('ok',dur)
