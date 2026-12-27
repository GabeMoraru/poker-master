// Card tables for the preflop solver: hand ranking, hand-strength buckets, sampled boards.
#pragma once
#include <algorithm>
#include <array>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <functional>
#include <map>
#include <string>
#include <thread>
#include <vector>
using namespace std;
typedef uint8_t u8; typedef uint16_t u16; typedef uint32_t u32; typedef uint64_t u64;

struct Rng { u64 s; explicit Rng(u64 seed) : s(seed * 0x9E3779B97F4A7C15ull + 0x1234567ull) { next(); next(); }
  inline u64 next() { s ^= s >> 12; s ^= s << 25; s ^= s >> 27; return s * 2685821657736338717ull; }
  inline u32 below(u32 n) { return u32(((next() >> 32) * u64(n)) >> 32); }
  inline float unit() { return (next() >> 40) * (1.0f / 16777216.0f); } };

inline void parallel(int n, int threads, const function<void(int, int)>& f) {
  atomic<int> next{0}; vector<thread> ts;
  for (int t = 0; t < threads; t++) ts.emplace_back([&, t] { for (int i; (i = next++) < n;) f(i, t); });
  for (auto& t : ts) t.join();
}

// card = rank*4+suit, rank 0 = deuce. Hole hand index: a>b, a*(a-1)/2+b.
inline int handIdx(int a, int b) { return a > b ? a * (a - 1) / 2 + b : b * (b - 1) / 2 + a; }
static int HA[1326], HB[1326], CLS[1326];  // CLS: row*13+col, ranks A..2, suited above the diagonal

// Rank sums below are unique for every multiset of 7 ranks with at most 4 of each.
static const int RK[13] = {0, 1, 5, 22, 98, 453, 2031, 8698, 22854, 83661, 262349, 636345, 1479181};
static vector<u16> NOFLUSH; static u16 FLUSH[8192];

inline int straightHigh(int m) { for (int h = 12; h >= 4; h--) if (((m >> (h - 4)) & 31) == 31) return h; return (m & 0x100F) == 0x100F ? 3 : -1; }
inline int topBits(int m, int n) { int r = 0; for (int i = 12; i >= 0 && n; i--) if (m >> i & 1) { r = r * 13 + i; n--; } return r; }
static u32 rawNoFlush(const int* c) {
  int m = 0, q = -1, t1 = -1, t2 = -1, p1 = -1, p2 = -1;
  for (int r = 12; r >= 0; r--) { if (c[r]) m |= 1 << r;
    if (c[r] == 4 && q < 0) q = r; else if (c[r] == 3) { if (t1 < 0) t1 = r; else if (t2 < 0) t2 = r; } else if (c[r] == 2) { if (p1 < 0) p1 = r; else if (p2 < 0) p2 = r; } }
  const u32 K = 1000000;
  if (q >= 0) return 7 * K + q * 13 + topBits(m & ~(1 << q), 1);
  if (t1 >= 0 && (t2 >= 0 || p1 >= 0)) return 6 * K + t1 * 13 + max(t2, p1);
  int s = straightHigh(m); if (s >= 0) return 4 * K + s;
  if (t1 >= 0) return 3 * K + t1 * 169 + topBits(m & ~(1 << t1), 2);
  if (p2 >= 0) return 2 * K + (p1 * 13 + p2) * 13 + topBits(m & ~(1 << p1) & ~(1 << p2), 1);
  if (p1 >= 0) return K + p1 * 2197 + topBits(m & ~(1 << p1), 3);
  return topBits(m, 5);
}
static void initCards() {
  for (int a = 1; a < 52; a++) for (int b = 0; b < a; b++) { int i = handIdx(a, b); HA[i] = a; HB[i] = b;
    int x = 12 - a / 4, y = 12 - b / 4; if (x > y) swap(x, y); CLS[i] = (a % 4 == b % 4) ? x * 13 + y : y * 13 + x; }
  vector<pair<u32, int>> raw; vector<int> c(13, 0);
  function<void(int, int, int)> rec = [&](int r, int left, int sum) {
    if (r == 13) { if (!left) raw.push_back({rawNoFlush(c.data()), sum}); return; }
    for (int k = 0; k <= min(4, left); k++) { c[r] = k; rec(r + 1, left - k, sum + k * RK[r]); } c[r] = 0; };
  rec(0, 7, 0);
  vector<pair<u32, int>> fl;
  for (int m = 0; m < 8192; m++) if (__builtin_popcount(m) >= 5) { int s = straightHigh(m); fl.push_back({s >= 0 ? 8000000 + s : 5000000 + topBits(m, 5), m}); }
  vector<u32> all; for (auto& x : raw) all.push_back(x.first); for (auto& x : fl) all.push_back(x.first);
  sort(all.begin(), all.end()); all.erase(unique(all.begin(), all.end()), all.end());
  auto id = [&](u32 v) { return u16(lower_bound(all.begin(), all.end(), v) - all.begin() + 1); };
  NOFLUSH.assign(7825760, 0); for (auto& x : raw) NOFLUSH[x.second] = id(x.first); for (auto& x : fl) FLUSH[x.second] = id(x.first);
}

// Rank of all 1326 hands on a 5-card board; 0 where the hand collides with the board.
static void rankBoard(const int* bd, u16* out) {
  int sum = 0, sm[4] = {0, 0, 0, 0}; u64 used = 0;
  for (int i = 0; i < 5; i++) { sum += RK[bd[i] / 4]; sm[bd[i] % 4] |= 1 << (bd[i] / 4); used |= 1ull << bd[i]; }
  int fs = -1; for (int s = 0; s < 4; s++) if (__builtin_popcount(sm[s]) >= 3) fs = s;
  int k = 0;
  for (int a = 1; a < 52; a++) { bool ua = used >> a & 1; int sa = sum + RK[a / 4]; int ma = fs >= 0 ? sm[fs] | (a % 4 == fs ? 1 << (a / 4) : 0) : 0;
    for (int b = 0; b < a; b++, k++) { if (ua || (used >> b & 1)) { out[k] = 0; continue; }
      u16 v = NOFLUSH[sa + RK[b / 4]];
      if (fs >= 0) { int m = ma | (b % 4 == fs ? 1 << (b / 4) : 0); if (__builtin_popcount(m) >= 5) v = max(v, FLUSH[m]); }
      out[k] = v; } }
}
// Equity of every hand against one random hand on a finished board.
static void strength(const u16* rk, float* hs) {
  static thread_local vector<int> head(8000, -1); int nxt[1326]; static thread_local vector<int> keys; keys.clear();
  for (int i = 0; i < 1326; i++) if (rk[i]) { if (head[rk[i]] < 0) keys.push_back(rk[i]); nxt[i] = head[rk[i]]; head[rk[i]] = i; }
  sort(keys.begin(), keys.end());
  int below = 0, cb[52] = {0};
  for (int k : keys) { int n = 0, ct[52] = {0};
    for (int i = head[k]; i >= 0; i = nxt[i]) { n++; ct[HA[i]]++; ct[HB[i]]++; }
    for (int i = head[k]; i >= 0; i = nxt[i]) hs[i] = ((below - cb[HA[i]] - cb[HB[i]]) + 0.5f * (n - ct[HA[i]] - ct[HB[i]] + 1)) / 990.0f;
    below += n; for (int c = 0; c < 52; c++) cb[c] += ct[c]; head[k] = -1; }
}

static const int NB = 200, NF = 12;
static const float CUT[NF] = {.1f, .2f, .3f, .4f, .5f, .6f, .7f, .8f, .875f, .93f, .97f, .99f};
struct Board { int flop; int turnIdx; int c[5]; };
struct Tables {
  vector<array<int, 3>> flops; vector<float> flopW; vector<array<int, 4>> turns; vector<Board> boards;
  vector<u8> flopB, turnB, riverB; vector<u16> rank; vector<float> eq2;
};
static u8 riverBucket(float x) { float y = .55f * x + .45f * (1 - sqrtf(max(0.f, 1 - x))); return u8(min(NB - 1, int(y * NB))); }

static vector<float> kmeans(const vector<float>& pts, int threads, u64 seed) {
  int n = pts.size() / NF; Rng r(seed); vector<float> c(NB * NF); vector<pair<float, int>> byMean(n);
  for (int i = 0; i < n; i++) { float s = 0; for (int f = 0; f < NF; f++) s += pts[i * NF + f]; byMean[i] = {s, i}; }
  sort(byMean.begin(), byMean.end());
  for (int k = 0; k < NB; k++) memcpy(&c[k * NF], &pts[byMean[size_t(k + r.unit()) * n / NB].second * NF], NF * 4);
  for (int it = 0; it < 40; it++) {
    vector<vector<double>> S(threads, vector<double>(NB * (NF + 1), 0));
    parallel(256, threads, [&](int j, int t) { for (int i = size_t(j) * n / 256; i < int(size_t(j + 1) * n / 256); i++) { const float* p = &pts[i * NF]; float bd = 1e9; int bk = 0;
        for (int k = 0; k < NB; k++) { float d = 0; for (int f = 0; f < NF; f++) { float x = p[f] - c[k * NF + f]; d += x * x; } if (d < bd) bd = d, bk = k; }
        for (int f = 0; f < NF; f++) S[t][bk * (NF + 1) + f] += p[f]; S[t][bk * (NF + 1) + NF]++; } });
    for (int k = 0; k < NB; k++) { double w = 0; for (auto& s : S) w += s[k * (NF + 1) + NF]; if (w < 1) { memcpy(&c[k * NF], &pts[r.below(n) * NF], NF * 4); continue; }
      for (int f = 0; f < NF; f++) { double v = 0; for (auto& s : S) v += s[k * (NF + 1) + f]; c[k * NF + f] = v / w; } } }
  return c;
}
static u8 nearest(const vector<float>& c, const float* p) { float bd = 1e9; int bk = 0; for (int k = 0; k < NB; k++) { float d = 0; for (int f = 0; f < NF; f++) { float x = p[f] - c[k * NF + f]; d += x * x; } if (d < bd) bd = d, bk = k; } return bk; }

static void buildTables(Tables& T, int nBoards, int threads) {
  map<array<int, 3>, int> canon; vector<int> mult;
  for (int a = 0; a < 52; a++) for (int b = a + 1; b < 52; b++) for (int c = b + 1; c < 52; c++) {
    int p[4] = {0, 1, 2, 3}; array<int, 3> best{99, 99, 99};
    do { array<int, 3> x{a / 4 * 4 + p[a % 4], b / 4 * 4 + p[b % 4], c / 4 * 4 + p[c % 4]}; sort(x.begin(), x.end()); best = min(best, x); } while (next_permutation(p, p + 4));
    auto it = canon.find(best); if (it == canon.end()) { canon[best] = T.flops.size(); T.flops.push_back(best); mult.push_back(1); } else mult[it->second]++; }
  int F = T.flops.size(); // 1755
  vector<float> feat(size_t(F) * 49 * 1326 * NF, 0); // turn features
  for (auto& f : T.flops) for (int t = 0, j = 0; j < 49; t++) if (t != f[0] && t != f[1] && t != f[2]) { T.turns.push_back({f[0], f[1], f[2], t}); j++; }
  parallel(F * 49, threads, [&](int i, int) { auto& q = T.turns[i]; float* o = &feat[size_t(i) * 1326 * NF]; u16 rk[1326]; float hs[1326];
    for (int r = 0; r < 52; r++) { if (r == q[0] || r == q[1] || r == q[2] || r == q[3]) continue; int b[5] = {q[0], q[1], q[2], q[3], r}; rankBoard(b, rk); strength(rk, hs);
      for (int h = 0; h < 1326; h++) if (rk[h]) for (int f = 0; f < NF; f++) o[h * NF + f] += hs[h] < CUT[f] ? 1.f / 46 : 0; } });
  auto dead = [&](int h, const int* c, int n) { for (int i = 0; i < n; i++) if (HA[h] == c[i] || HB[h] == c[i]) return true; return false; };
  vector<float> ff(size_t(F) * 1326 * NF, 0);
  parallel(F, threads, [&](int i, int) { for (int j = 0; j < 49; j++) { auto& q = T.turns[i * 49 + j]; for (int h = 0; h < 1326; h++) if (!dead(h, q.data(), 4)) for (int f = 0; f < NF; f++) ff[(size_t(i) * 1326 + h) * NF + f] += feat[((size_t(i) * 49 + j) * 1326 + h) * NF + f] / 47; } });
  Rng r(7); vector<float> sf, st;
  while (sf.size() < 400000u * NF) { int i = r.below(F), h = r.below(1326); if (r.unit() * 24 > mult[i] || dead(h, T.flops[i].data(), 3)) continue; float* p = &ff[(size_t(i) * 1326 + h) * NF]; sf.insert(sf.end(), p, p + NF); }
  while (st.size() < 400000u * NF) { int i = r.below(F), j = i * 49 + r.below(49), h = r.below(1326); if (r.unit() * 24 > mult[i] || dead(h, T.turns[j].data(), 4)) continue; float* p = &feat[(size_t(j) * 1326 + h) * NF]; st.insert(st.end(), p, p + NF); }
  auto cf = kmeans(sf, threads, 1), ct = kmeans(st, threads, 2);
  T.flopB.resize(size_t(F) * 1326); T.turnB.resize(size_t(F) * 49 * 1326);
  parallel(F, threads, [&](int i, int) { for (int h = 0; h < 1326; h++) { T.flopB[i * 1326 + h] = nearest(cf, &ff[(size_t(i) * 1326 + h) * NF]);
      for (int j = 0; j < 49; j++) { size_t k = (size_t(i) * 49 + j) * 1326 + h; T.turnB[k] = nearest(ct, &feat[k * NF]); } } });
  vector<double> cum; double s = 0; for (int m : mult) cum.push_back(s += m);
  for (int i = 0; i < nBoards; i++) { int f = lower_bound(cum.begin(), cum.end(), (r.next() >> 12) * s / 4503599627370496.0) - cum.begin(); f = min(f, F - 1); int j = r.below(49); auto& q = T.turns[f * 49 + j]; int c; do c = r.below(52); while (c == q[0] || c == q[1] || c == q[2] || c == q[3]);
    T.boards.push_back({f, f * 49 + j, {q[0], q[1], q[2], q[3], c}}); }
  T.rank.resize(size_t(nBoards) * 1326); T.riverB.resize(size_t(nBoards) * 1326);
  parallel(nBoards, threads, [&](int i, int) { u16* rk = &T.rank[size_t(i) * 1326]; float hs[1326]; rankBoard(T.boards[i].c, rk); strength(rk, hs); for (int h = 0; h < 1326; h++) T.riverB[size_t(i) * 1326 + h] = rk[h] ? riverBucket(hs[h]) : 0; });
  vector<vector<double>> W(threads, vector<double>(169 * 169, 0)), N = W;
  parallel(nBoards, threads, [&](int i, int t) { Rng q(i + 99); u16* rk = &T.rank[size_t(i) * 1326]; for (int k = 0; k < 6000; k++) { int a = q.below(1326), b = q.below(1326); if (!rk[a] || !rk[b] || HA[a] == HA[b] || HA[a] == HB[b] || HB[a] == HA[b] || HB[a] == HB[b]) continue;
      float v = rk[a] > rk[b] ? 1 : rk[a] == rk[b] ? .5 : 0; int x = CLS[a] * 169 + CLS[b], y = CLS[b] * 169 + CLS[a]; W[t][x] += v; N[t][x]++; W[t][y] += 1 - v; N[t][y]++; } });
  T.eq2.assign(169 * 169, .5f); for (int i = 0; i < 169 * 169; i++) { double w = 0, n = 0; for (int t = 0; t < threads; t++) w += W[t][i], n += N[t][i]; if (n) T.eq2[i] = w / n; }
}
template <class V> static void io(FILE* f, V& v, bool wr) { size_t n = v.size(); if (wr) { fwrite(&n, 8, 1, f); fwrite(v.data(), sizeof(v[0]), n, f); } else { if (fread(&n, 8, 1, f) != 1) abort(); v.resize(n); if (fread(v.data(), sizeof(v[0]), n, f) != n) abort(); } }
static void loadTables(Tables& T, const char* path, int nBoards, int threads) {
  FILE* f = fopen(path, "rb"); bool have = f; if (!have) { buildTables(T, nBoards, threads); f = fopen(path, "wb"); if (!f) abort(); }
  io(f, T.boards, !have); io(f, T.flopB, !have); io(f, T.turnB, !have); io(f, T.riverB, !have); io(f, T.rank, !have); io(f, T.eq2, !have); fclose(f);
}
