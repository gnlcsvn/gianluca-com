// Fixed-point search for sentences that count letters.
// 1) solve(): one text that counts itself. Exact meet-in-the-middle over a window of counts.
// 2) ring():  k texts, each counting the next. Deterministic walk plus a table of wording variants.
// Builds natively (gcc) and for the browser (clang --target=wasm32 -msimd128).
#include <stdint.h>
#ifdef __wasm__
#include <wasm_simd128.h>
#define EXPORT __attribute__((visibility("default")))
typedef unsigned long size_t;
void *memset(void*d,int c,size_t n){uint8_t*p=d;while(n--)*p++=c;return d;}
void *memcpy(void*d,const void*s,size_t n){uint8_t*p=d;const uint8_t*q=s;while(n--)*p++=*q++;return d;}
#else
#include <string.h>
#include <immintrin.h>
#define EXPORT
#endif
typedef uint8_t u8; typedef uint32_t u32; typedef uint64_t u64; typedef int32_t i32;

static u64 rs=88172645463325252ull;
static inline u32 rnd(void){rs^=rs<<13;rs^=rs>>7;rs^=rs<<17;return (u32)(rs>>16);}
EXPORT void seed(u32 s){rs=88172645463325252ull^((u64)s*0x9E3779B97F4A7C15ull);if(!rs)rs=1;for(int i=0;i<8;i++)rnd();}

/* ---------- 1. one text that counts itself ---------- */
// Rows 0..nl-1 are letters, rows nl..nr-1 are grand totals (letters, ink, strokes ...).
// x[row] = base[row] + sum over listed letters (M[l][row] + W[x_l][row]) + sum over totals WT[x_t][row]
#define MAXL 36
#define MAXV 160
#define NW 12000
#define HR 4096
static int16_t W[NW][MAXL], WT[NW][MAXL], M[MAXL][MAXL];
static i32 base[MAXL], sol[MAXL], nl, nr, nmax; static double ways;
EXPORT int16_t* p_words(void){return &W[0][0];}
EXPORT int16_t* p_wt(void){return &WT[0][0];}
EXPORT int16_t* p_mention(void){return &M[0][0];}
EXPORT i32* p_base(void){return base;}
EXPORT i32* p_sol(void){return sol;}
EXPORT double get_ways(void){return ways;}

static i32 V[MAXL][MAXV], nv[MAXL]; static u32 R[MAXL], g[MAXL][MAXV];
#define HB 26
static u32 bitmap[1u<<(HB-5)];
#define AMAX (1u<<20)
static u32 A[AMAX], A2[AMAX], In[1<<13], In2[1<<13], Ou[1<<16], Ou2[1<<16];
#define TS (1u<<21)
static u32 tabk[TS]; static i32 tabv[TS];

static void count(const i32*x,i32*y){ // letters and totals of the text that states x
  for(int k=0;k<nr;k++)y[k]=base[k];
  for(int l=0;l<nr;l++)if(x[l]>0){int q=x[l]>nmax?nmax:x[l];const int16_t*w=l<nl?W[q]:WT[q],*m=M[l];for(int k=0;k<nr;k++)y[k]+=w[k]+m[k];}
}
static u32 build(u32*x,u32*y,const int*ls,int n){ // every sum of one option per row
  u32 m=1; x[0]=0;
  for(int i=0;i<n;i++){int l=ls[i];u32 k=0;for(int v=0;v<nv[l];v++)for(u32 j=0;j<m;j++)y[k++]=x[j]+g[l][v];m=k;memcpy(x,y,m*4);}
  return m;
}
static void unpack(u32 idx,const int*ls,int n){
  u32 m=1,sz[MAXL];for(int i=0;i<n;i++){sz[i]=m;m*=nv[ls[i]];}
  for(int i=n-1;i>=0;i--){u32 v=idx/sz[i];idx-=v*sz[i];sol[ls[i]]=V[ls[i]][v];}
}
static int check(void){i32 y[MAXL];count(sol,y);for(int k=0;k<nr;k++)if(y[k]!=sol[k])return 0;return 1;}
static double lg2(double v){double r=0;while(v>=2){v/=2;r++;}double f=0.5;for(int i=0;i<12;i++){v*=v;if(v>=2){v/=2;r+=f;}f/=2;}return r;}
// budget = log2 of the number of combinations to cover. Returns 1 when sol[] is a true text.
EXPORT int solve(int letters,int rows,int nm,double budget){
  nl=letters;nr=rows;nmax=nm; int n=nr;
  // sample typical counts by iterating the map from random starts
  static u32 H[MAXL][HR]; memset(H,0,sizeof H);
  i32 x[MAXL],y[MAXL];
  for(int r=0;r<300;r++){
    for(int l=0;l<n;l++)x[l]=base[l]+rnd()%14;
    for(int t=0;t<12;t++){count(x,y);memcpy(x,y,sizeof x);if(t>5)for(int l=0;l<n;l++){int d=x[l]-base[l];if(d>=0&&d<HR)H[l][d]++;}}
  }
  // rank the values each row takes, most frequent first; totals are smoothed because they spread out
  static i32 ord[MAXL][MAXV]; static u32 cnt[MAXL][MAXV]; double cov[MAXL],lg=0; int avail[MAXL];
  for(int l=0;l<n;l++){
    if(l>=nl){static u32 s[HR];const int B=6;for(int d=0;d<HR;d++){u32 q=0;for(int e=d-B;e<=d+B;e++)if(e>=0&&e<HR)q+=H[l][e];s[d]=q;}memcpy(H[l],s,sizeof s);}
    int c=0;
    while(c<MAXV){int b=0;for(int d=1;d<HR;d++)if(H[l][d]>H[l][b])b=d;if(!H[l][b])break;ord[l][c]=b;cnt[l][c++]=H[l][b];H[l][b]=0;}
    avail[l]=c;nv[l]=1;V[l][0]=base[l]+ord[l][0];cov[l]=cnt[l][0];
  }
  // widen the windows where one more value buys the most coverage
  static double L2[MAXV+1]; if(!L2[2])for(int i=1;i<=MAXV;i++)L2[i]=lg2(i);
  for(;;){
    int b=-1;double bg=0;
    for(int l=0;l<n;l++)if(nv[l]<avail[l]){double gain=(double)cnt[l][nv[l]]/cov[l]/(L2[nv[l]+1]-L2[nv[l]]);if(gain>bg){bg=gain;b=l;}}
    if(b<0)break; double nlg=lg-L2[nv[b]]+L2[nv[b]+1]; if(nlg>budget)break;
    V[b][nv[b]]=base[b]+ord[b][nv[b]];cov[b]+=cnt[b][nv[b]];nv[b]++;lg=nlg;
  }
  // linear hash: hash(sum of vectors) = sum of hashes
  for(int l=0;l<n;l++)R[l]=((rnd()<<1)^rnd())|1;
  u32 T=0;for(int l=0;l<n;l++)T+=R[l]*(u32)base[l];
  for(int l=0;l<n;l++)for(int v=0;v<nv[l];v++){int c=V[l][v];u32 h=R[l]*(u32)c;if(c>0){int q=c>nm?nm:c;const int16_t*w=l<nl?W[q]:WT[q];for(int k=0;k<n;k++)h-=R[k]*(u32)(w[k]+M[l][k]);}g[l][v]=h;}
  // split into a table side A and a scan side In x Ou
  int o2[MAXL];for(int l=0;l<n;l++)o2[l]=l;
  for(int i=1;i<n;i++)for(int j=i;j>0&&nv[o2[j]]>nv[o2[j-1]];j--){int t=o2[j];o2[j]=o2[j-1];o2[j-1]=t;}
  int la[MAXL],li[MAXL],lo[MAXL],na=0,ni=0,no=0; double sa=0,si=0,so=0,ta=(lg-3)/2; if(ta>19.9)ta=19.9; if(ta<0)ta=0;
  for(int i=0;i<n;i++){int l=o2[i];double q=L2[nv[l]];
    if(sa+q<=ta){la[na++]=l;sa+=q;} else if(si+q<=11.5&&si<=so){li[ni++]=l;si+=q;} else if(so+q<=15.95){lo[no++]=l;so+=q;} else if(si+q<=12.95){li[ni++]=l;si+=q;} else if(sa+q<=19.95){la[na++]=l;sa+=q;} else {nv[l]=1;la[na++]=l;}
  }
  ways=1;for(int l=0;l<n;l++)ways*=nv[l];
  u32 mA=build(A,A2,la,na),mI=build(In,In2,li,ni),mO=build(Ou,Ou2,lo,no);
  int hb=10;while((1u<<hb)<mA*24&&hb<HB)hb++; int sh=32-hb; memset(bitmap,0,(1u<<(hb-5))*4);
  int tb=4;while((1u<<tb)<mA*2)tb++; u32 tm=(1u<<tb)-1; memset(tabv,0xff,(1u<<tb)*4);
  for(u32 i=0;i<mA;i++){u32 h=A[i];bitmap[h>>(sh+5)]|=1u<<((h>>sh)&31);u32 p=(h*2654435761u)>>(32-tb);while(tabv[p]>=0)p=(p+1)&tm;tabv[p]=i;tabk[p]=h;}
  for(u32 o=0;o<mO;o++){
    u32 t=T-Ou[o];
    for(u32 i=0;i<mI;i++){
      u32 h=t-In[i];
      if((bitmap[h>>(sh+5)]>>((h>>sh)&31))&1){
        u32 p=(h*2654435761u)>>(32-tb);
        while(tabv[p]>=0){if(tabk[p]==h){unpack(tabv[p],la,na);unpack(i,li,ni);unpack(o,lo,no);if(check())return 1;}p=(p+1)&tm;}
      }
    }
  }
  return 0;
}

/* ---------- 2. a ring of texts, each counting the next ---------- */
#define MAXK 16
static u8 RW[MAXK][256][32] __attribute__((aligned(32)));  // letters in the words for n, language i
static u8 RB[MAXK][32] __attribute__((aligned(32)));       // fixed letters of sentence i
static u8 RV[1<<14][32] __attribute__((aligned(32)));      // fixed letters of sentence 1 in every wording
static u8 RA[MAXK][32] __attribute__((aligned(32)));       // result: counts stated by sentence i
static u8 cur[32] __attribute__((aligned(32)));
static u32 RR[32], vh[1<<14]; static u32 vbit[1<<15]; // 2^20 bits
static double evals; static i32 found_v;
static i32 want_total;   // 0, or the exact number of letters of the whole ring
EXPORT u8* p_rw(void){return &RW[0][0][0];}
EXPORT u8* p_rb(void){return &RB[0][0];}
EXPORT u8* p_rv(void){return &RV[0][0];}
EXPORT u8* p_ra(void){return &RA[0][0];}
EXPORT double get_evals(void){return evals;}
EXPORT int get_variant(void){return found_v;}
EXPORT void set_total(int t){want_total=t;}
static int nvar;
EXPORT void ring_init(int nvars){
  nvar=nvars; evals=0; for(int i=0;i<32;i++)RR[i]=((rnd()<<1)^rnd())|1;
  memset(vbit,0,sizeof vbit);
  for(int v=0;v<nvars;v++){u32 h=0;for(int i=0;i<32;i++)h+=RR[i]*RV[v][i];vh[v]=h;vbit[h>>17]|=1u<<((h>>12)&31);}
  for(int i=0;i<32;i++)cur[i]=RV[rnd()%nvars][i]+rnd()%6;
}
// out = b + sum over listed letters (the letter itself + the letters of its number word)
static inline void step(u8*restrict out,const u8*restrict in,const u8*restrict b,const u8 (*restrict w)[32]){
#ifdef __wasm__
  v128_t x0=wasm_v128_load(in),x1=wasm_v128_load(in+16),one=wasm_i8x16_splat(1);
  v128_t s0=wasm_i8x16_add(wasm_v128_load(b),wasm_u8x16_min(x0,one)),s1=wasm_i8x16_add(wasm_v128_load(b+16),wasm_u8x16_min(x1,one));
  for(int i=0;i<32;i++){const u8*p=w[in[i]];s0=wasm_i8x16_add(s0,wasm_v128_load(p));s1=wasm_i8x16_add(s1,wasm_v128_load(p+16));}
  wasm_v128_store(out,s0);wasm_v128_store(out+16,s1);
#else
  __m256i x=_mm256_load_si256((const void*)in),s=_mm256_add_epi8(_mm256_load_si256((const void*)b),_mm256_min_epu8(x,_mm256_set1_epi8(1)));
  for(int i=0;i<32;i++)s=_mm256_add_epi8(s,_mm256_load_si256((const void*)w[in[i]]));
  _mm256_store_si256((void*)out,s);
#endif
}
// sentence i states the letters of sentence i+1. cur = counts of sentence 1, stated by sentence 0.
EXPORT int ring(int k,int iters){
  static const u8 Z[32] __attribute__((aligned(32)))={0};
  u8 a[MAXK][32] __attribute__((aligned(32))); u8 w1[32] __attribute__((aligned(32)));
  memcpy(a[0],cur,32);
  for(int it=0;it<iters;it++){
    // sentence 0 is now fixed -> its letters are what sentence k-1 states, and so on back to sentence 1
    step(a[k-1],a[0],RB[0],RW[0]);
    for(int j=k-1;j>=2;j--)step(a[j-1],a[j],RB[j],RW[j]);
    step(w1,a[1],Z,RW[1]);               // sentence 1 without its fixed words
    u32 h=0;for(int i=0;i<32;i++)h+=RR[i]*(u32)((u8)(a[0][i]-w1[i]));
    if((vbit[h>>17]>>((h>>12)&31))&1){
      for(int v=0;v<nvar;v++)if(vh[v]==h){
        int ok=1;for(int i=0;i<32;i++)if((u8)(w1[i]+RV[v][i])!=a[0][i]){ok=0;break;}
        if(ok&&want_total){int t=0;for(int j=0;j<k;j++)for(int i=0;i<32;i++)t+=a[j][i];if(t!=want_total)ok=0;}
        if(ok){found_v=v;evals+=it+1;for(int j=0;j<k;j++)memcpy(RA[j],a[j],32);memcpy(cur,a[0],32);cur[rnd()&15]++;return 1;}
      }
    }
    const u8*b=RV[(u32)(((u64)rnd()*nvar)>>32)];
    for(int i=0;i<32;i++)a[0][i]=w1[i]+b[i];
  }
  evals+=iters; memcpy(cur,a[0],32);
  return 0;
}
