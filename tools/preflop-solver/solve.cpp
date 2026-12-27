// Offline preflop solver for the coach. Deals random hands and boards and lets every seat play
// against the others, before AND after the flop, with Monte Carlo counterfactual regret
// minimisation (external sampling). After the flop, hands are grouped into 200 strength buckets
// per street and a few bet sizes. No rake, no ante, equal stacks. See README.md.
//   solve tables.bin out.bin players minutes [open=2.5] [mode=normal|limp|nolimp] [threads=4]
#include "cards.h"

static int N = 9; static float STACK = 100, OPEN = 2.5; static bool LIMP = false, NOLIMP = false;
static inline float half(float x) { return roundf(x * 2) / 2; }
static int postOrder(int s) { return N == 2 ? 1 - s : (s + 2) % N; }  // small blind first, button last

// ---------- after the flop: betting-tree shapes shared by every line with the same pot and stacks
struct PNode { u8 type, who, street, nact, live, allin; u32 info; int child[5]; float extra[4]; }; // type 0 decision, 1 all fold, 2 showdown
struct Shape { int n; float pot, stack; vector<PNode> nodes; u32 size = 0; };
struct PState { int street, live, allin, toAct, toMove, raises; float bet, inv[4], base[4]; };
static int nextLive(const Shape& s, const PState& p, int i) { for (int k = 1; k <= s.n; k++) { int j = (i + k) % s.n; if ((p.live >> j & 1) && !(p.allin >> j & 1)) return j; } return -1; }
static int growPost(Shape& S, PState p) {
  int id = S.nodes.size(); S.nodes.push_back({}); PNode nd{}; nd.live = p.live; nd.street = p.street;
  for (int i = 0; i < 4; i++) nd.extra[i] = p.inv[i];
  int cnt = __builtin_popcount(p.live);
  if (cnt == 1) { nd.type = 1; S.nodes[id] = nd; return id; }
  while (p.toMove == 0) {
    int canAct = __builtin_popcount(p.live & ~p.allin);
    if (p.street == 2 || canAct <= 1) { nd.type = 2; nd.allin = p.street < 2; S.nodes[id] = nd; return id; }
    p.street++; p.bet = 0; p.raises = 0; p.toMove = canAct; for (int i = 0; i < 4; i++) p.base[i] = p.inv[i];
    p.toAct = nextLive(S, p, S.n - 1);
  }
  nd.type = 0; nd.who = p.toAct; nd.street = p.street; nd.nact = 0; int me = p.toAct;
  float pot = S.pot; for (int i = 0; i < S.n; i++) pot += p.inv[i];
  float mine = p.inv[me] - p.base[me], toCall = p.bet - mine, maxTo = S.stack - p.base[me];
  vector<PState> kids;
  auto advance = [&](PState q) { q.toMove--; if (q.toMove > 0) q.toAct = nextLive(S, q, me); kids.push_back(q); };
  if (toCall > 0) { PState q = p; q.live &= ~(1 << me); advance(q); }
  { PState q = p; q.inv[me] = p.base[me] + p.bet; if (q.inv[me] >= S.stack - .01f) q.allin |= 1 << me; advance(q); }
  vector<float> to; bool othersCanAct = __builtin_popcount(p.live & ~p.allin) > 1; bool hu = S.n == 2;
  if (othersCanAct) {
    if (p.bet == 0) { static const float A[3][2] = {{.33f, .8f}, {.6f, 1.25f}, {.6f, 1.25f}}; if (hu) to = {A[p.street][0] * pot, A[p.street][1] * pot}; else to = {(p.street ? .7f : .5f) * pot}; if (p.street && maxTo < 2.6f * pot && hu) to.push_back(maxTo); }
    else if (p.raises < (hu ? 3 : 2) && (cnt <= 3)) { float r = p.bet + .8f * (pot + toCall); if (p.raises < 2) to = {r}; else to = {maxTo}; }
    for (float& t : to) if (t > .6f * maxTo) t = maxTo; sort(to.begin(), to.end()); to.erase(unique(to.begin(), to.end(), [](float a, float b) { return fabsf(a - b) < .5f; }), to.end());
    for (float t : to) if (t > p.bet + .01f) { PState q = p; q.inv[me] = p.base[me] + t; q.bet = t; q.raises++; if (t >= maxTo - .01f) q.allin |= 1 << me; q.toMove = __builtin_popcount(q.live & ~q.allin & ~(1 << me)) + 1; advance(q); }
  }
  nd.nact = kids.size(); nd.info = S.size; S.size += NB * nd.nact; S.nodes[id] = nd;
  for (size_t k = 0; k < kids.size(); k++) { int c = growPost(S, kids[k]); S.nodes[id].child[k] = c; }
  return id;
}
static map<string, int> shapeOf; static vector<Shape*> shapes;
static int getShape(int n, float pot, float stack) { // pots within half a blind share a shape; payoffs use the true pot
  char k[64]; snprintf(k, 64, "%d/%.0f/%.0f", n, pot, stack); auto it = shapeOf.find(k); if (it != shapeOf.end()) return it->second;
  Shape* s = new Shape; s->n = n; s->pot = pot; s->stack = stack; PState p{}; p.street = 0; p.live = (1 << n) - 1; p.toMove = n; p.toAct = 0; if (stack < .6f) { p.allin = p.live; p.toMove = 0; p.street = 0; }
  growPost(*s, p); shapes.push_back(s); return shapeOf[k] = shapes.size() - 1;
}

// ---------- before the flop
struct Node { u8 type, who, nact, raises, limpers, callers; int child[5]; float to[5]; float inv[9]; u16 live; u32 info; // type 0 decision, 1 all fold, 2 all-in showdown, 3 flop
  int shape; u64 base; u8 n, seat[4]; string hist; };
static vector<Node> tree; static u32 preInfos = 0; static u64 postSize = 0; static map<string, u64> sharedBase;
struct State { float inv[9], bet, lastInc; u16 live, allin, acted; int toAct, raises, limpers, callers, aggr; int rs[8]; u16 limped; int firstLimper; string hist; };

static vector<float> raiseSizes(const State& s, int me) {
  float pot = 0; for (int i = 0; i < N; i++) pot += s.inv[i];
  bool blind = me >= N - 2; auto ip = [&](int v) { return postOrder(me) > postOrder(v); };
  float r;
  if (s.raises == 0) {
    if (s.limpers == 0) r = (N > 2 && me == N - 2 && OPEN < 4) ? OPEN + .5f : OPEN;
    else if (N == 2 || (s.limpers == 1 && (s.hist.find('c') != string::npos) && me == N - 1 && s.inv[N - 2] == 1 && !LIMP)) r = max(3.5f, OPEN); // big blind against a small-blind limp
    else r = max(3.f, OPEN) + s.limpers + (blind ? 1 : 0);
  } else if (s.raises == 1) r = s.bet * (ip(s.aggr) ? 3.f : (me == N - 1 ? 4.4f : 4.2f)) + s.callers * s.bet;
  else if (s.raises == 2) r = s.bet * (ip(s.aggr) ? 2.2f : 2.6f) + s.callers * s.bet * .8f;
  else r = s.bet * 2.2f;
  r = half(r); if (r > .4f * STACK) return {STACK};
  if (s.raises == 2) return {r, STACK};
  return {r};
}
static map<string, u32> sharedInfo; // decisions that differ only in details, such as which seat called, learn together
static string keyOf(const State& s, int me, const Node& nd) { // the same grouping as keyOf in src/preflop/spot.ts
  auto isIn = [&](int i) { return (s.live >> i & 1) && (s.acted >> i & 1) && i != me; };
  int a = s.raises > 0 ? s.rs[0] : -1, b = s.raises > 1 ? s.rs[1] : -1, others = 0; char k[96];
  if (s.raises == 0) snprintf(k, 96, "l%d.%d.%d", s.limpers ? s.firstLimper : -1, me, min(2, s.limpers));
  else if (s.raises == 1 && !s.limpers) snprintf(k, 96, "v%d.%d.%d", a, me, min(2, s.callers));
  else if (s.raises == 1) { for (int i = 0; i < N; i++) if (i != a && isIn(i) && (s.limped >> i & 1)) others = 1; snprintf(k, 96, "%c%d.%d.%d", s.limped >> me & 1 ? 'i' : 'j', a, me, others); }
  else { for (int i = 0; i < N; i++) if (i != a && i != b && isIn(i)) others++; bool acted = s.acted >> me & 1; int last = s.rs[s.raises - 1];
    if (s.raises == 2 && acted && me != a) snprintf(k, 96, "s%d.%d.%d.%d", b, me, s.live >> a & 1, s.limpers > 0);
    else snprintf(k, 96, "%d:%d.%d.%d.%d.%d.%d", s.raises, a, b, last, me, min(1, others), s.limpers > 0); }
  string r = k; for (int i = 0; i < nd.nact; i++) { snprintf(k, 96, "/%g", nd.to[i]); r += k; } return r;
}
static int grow(State s) {
  int id = tree.size(); tree.push_back({}); Node nd{}; memcpy(nd.inv, s.inv, sizeof nd.inv); nd.live = s.live; nd.hist = s.hist; nd.raises = s.raises; nd.limpers = s.limpers; nd.callers = s.callers;
  int cnt = __builtin_popcount(s.live);
  auto done = [&]() { tree[id] = nd; return id; };
  if (cnt == 1) { nd.type = 1; return done(); }
  int who = -1; for (int k = 1; k <= N; k++) { int j = (s.toAct + k) % N; if ((s.live >> j & 1) && !(s.allin >> j & 1) && (!(s.acted >> j & 1) || s.inv[j] < s.bet - .01f)) { who = j; break; } }
  if (who >= 0 && __builtin_popcount(s.live & ~s.allin) == 1 && s.inv[who] >= s.bet - .01f) who = -1;
  if (who < 0) {
    vector<pair<int, int>> o; for (int i = 0; i < N; i++) if (s.live >> i & 1) o.push_back({postOrder(i), i}); sort(o.begin(), o.end());
    nd.n = o.size(); for (size_t i = 0; i < o.size() && i < 4; i++) nd.seat[i] = o[i].second;
    if (__builtin_popcount(s.live & ~s.allin) <= 1) { nd.type = 2; return done(); }
    if (cnt > 4) abort();
    nd.type = 3; float pot = 0; for (int i = 0; i < N; i++) pot += s.inv[i]; nd.shape = getShape(cnt, pot, STACK - s.bet);
    string key; if (cnt > 2) { int a = -1; for (int i = 0; i < cnt; i++) if (nd.seat[i] == s.aggr) a = i; int early = s.aggr >= 0 && s.aggr < N - 5; key = to_string(nd.shape) + "/" + to_string(a) + "/" + to_string(early) + "/" + to_string(s.raises); }
    if (cnt > 2 && sharedBase.count(key)) nd.base = sharedBase[key]; else { nd.base = postSize; postSize += shapes[nd.shape]->size; if (cnt > 2) sharedBase[key] = nd.base; }
    return done();
  }
  nd.type = 0; nd.who = who; float toCall = s.bet - s.inv[who]; int na = 0; vector<State> kids;
  auto add = [&](State q, char c, float to) { q.toAct = who; q.acted |= 1 << who; char b[24]; if (c == 'r') snprintf(b, 24, "r%g", to); else snprintf(b, 24, "%c", c); q.hist += (q.hist.empty() ? "" : ",") + string(b); nd.to[na++] = to; kids.push_back(q); };
  if (toCall > 0) { State q = s; q.live &= ~(1 << who); add(q, 'f', 0); }
  // Who may call: caps on callers keep the tree finite; the big blind may always close the action.
  int inPot = 0; for (int i = 0; i < N; i++) if ((s.live >> i & 1) && ((s.acted >> i & 1) && s.inv[i] >= 1)) inPot++;
  bool allinBet = s.bet >= STACK - .01f, invested = (s.acted >> who & 1);
  bool call;
  if (toCall <= 0) call = true;
  else if (allinBet || invested) call = true;
  else if (s.raises == 0) call = LIMP ? inPot < (who >= N - 2 ? 3 : 2) || (inPot == 0) : (!NOLIMP && who == N - 2 && inPot == 0);
  else if (s.raises == 1) call = inPot < (who == N - 1 ? 4 : 3) && !(LIMP && s.limpers >= 2 && inPot >= 3);
  else call = s.raises == 2 && inPot <= 2;
  if (LIMP && s.raises == 0 && inPot == 0 && who == N - 2) call = false;
  if (call) { State q = s; q.inv[who] = s.bet; if (s.bet >= STACK - .01f) q.allin |= 1 << who; if (toCall > 0) { if (s.raises == 0) { if (!q.limpers++) q.firstLimper = who; q.limped |= 1 << who; } else q.callers++; } add(q, toCall > 0 ? 'c' : 'x', s.bet); }
  if (!allinBet && !(LIMP && s.raises == 0 && s.limpers == 0)) for (float r : raiseSizes(s, who)) if (r > s.bet && (invested || inPot < 4 || r >= STACK)) { State q = s; q.inv[who] = r; q.lastInc = r - s.bet; q.bet = r; q.rs[q.raises++] = who; q.callers = 0; q.aggr = who; if (r >= STACK - .01f) q.allin |= 1 << who; add(q, 'r', r); }
  nd.nact = na; auto slot = sharedInfo.emplace(keyOf(s, who, nd), preInfos); nd.info = slot.first->second; if (slot.second) preInfos += 169 * na; tree[id] = nd;
  for (int k = 0; k < na; k++) { int c = grow(kids[k]); tree[id].child[k] = c; }
  return id;
}

// ---------- learning
static Tables T; static float *PR, *PS, *RG, *EV, *EW; // preflop regret, strategy sum; postflop regret; action values
static float limpP[169]; static atomic<bool> stopAll{false}; static atomic<int> phase{0}; static atomic<u64> deals{0}; static float tremble = .002f;
struct Ctx { Rng r; const Board* bd; const u16* rk; const u8* fb; const u8* tb; const u8* rb; int hole[9], cls[9]; int me; float ex = 0; Ctx(u64 s) : r(s) {} };
static inline void match(const float* reg, int n, float* out) { float s = 0; for (int i = 0; i < n; i++) { out[i] = reg[i] > 0 ? reg[i] : 0; s += out[i]; } if (s > 0) { s = 1 / s; for (int i = 0; i < n; i++) out[i] *= s; } else for (int i = 0; i < n; i++) out[i] = 1.f / n; }

struct Line { const Node* nd; const Shape* sh; float* R; int myPos; float dead; };
static float showdown(Ctx& c, const Node& nd, int liveMask, const float* extra, float pot, float mine) {
  int best = 0, ties = 0; bool win = false;
  for (int i = 0; i < nd.n; i++) if (liveMask >> i & 1) { int v = c.rk[c.hole[nd.seat[i]]]; if (v > best) best = v, ties = 1, win = nd.seat[i] == c.me; else if (v == best) { ties++; if (nd.seat[i] == c.me) win = true; } }
  return (win ? pot / ties : 0) - mine;
}
static float post(Ctx& c, const Line& L, int id, float w) {
  const PNode& p = L.sh->nodes[id];
  if (!(p.live >> L.myPos & 1)) return -(L.nd->inv[c.me] + p.extra[L.myPos]);
  if (p.type) { float pot = L.dead; for (int i = 0; i < L.sh->n; i++) pot += p.extra[i]; float mine = L.nd->inv[c.me] + p.extra[L.myPos];
    return p.type == 1 ? pot - mine : showdown(c, *L.nd, p.live, p.extra, pot, mine); }
  int seat = L.nd->seat[p.who], h = c.hole[seat]; int b = p.street == 0 ? c.fb[h] : p.street == 1 ? c.tb[h] : c.rb[h];
  float* R = L.R + p.info + b * p.nact; float s[5]; match(R, p.nact, s);
  if (p.who == L.myPos) { float v[5], ev = 0; for (int a = 0; a < p.nact; a++) { v[a] = post(c, L, p.child[a], w); ev += s[a] * v[a]; } for (int a = 0; a < p.nact; a++) R[a] += w * (v[a] - ev); return ev; }
  float u = c.r.unit(); int a = 0; while (a < p.nact - 1 && (u -= s[a]) >= 0) a++;
  return post(c, L, p.child[a], w);
}
static float pre(Ctx& c, int id, float w, float reach) {
  const Node& n = tree[id]; int me = c.me;
  if (!(n.live >> me & 1)) return -n.inv[me];
  if (n.type) { float pot = 0; for (int i = 0; i < N; i++) pot += n.inv[i];
    if (n.type == 1) return pot - n.inv[me];
    if (n.type == 2) { if (n.n == 2) { int o = n.seat[0] == me ? n.seat[1] : n.seat[0]; return pot * T.eq2[c.cls[me] * 169 + c.cls[o]] - n.inv[me]; } 
      int best = 0, ties = 0; bool win = false; for (int i = 0; i < N; i++) if (n.live >> i & 1) { int v = c.rk[c.hole[i]]; if (v > best) best = v, ties = 1, win = i == me; else if (v == best) { ties++; if (i == me) win = true; } } return (win ? pot / ties : 0) - n.inv[me]; }
    Line L{&n, shapes[n.shape], RG + n.base, 0, pot}; for (int i = 0; i < n.n; i++) if (n.seat[i] == me) L.myPos = i;
    return post(c, L, 0, w); }
  int k = c.cls[n.who]; float* R = PR + n.info + k * n.nact; float s[5]; match(R, n.nact, s);
  if (n.who == me) { float v[5], ev = 0; for (int a = 0; a < n.nact; a++) { v[a] = pre(c, n.child[a], w, reach * s[a]); ev += s[a] * v[a]; }
    for (int a = 0; a < n.nact; a++) R[a] += w * (v[a] - ev);
    if (phase >= 1) { float* S = PS + n.info + k * n.nact; for (int a = 0; a < n.nact; a++) S[a] += w * (reach + 1e-6f) * s[a]; float* E = EV + n.info + k * n.nact; for (int a = 0; a < n.nact; a++) E[a] += w * (v[a] + n.inv[me]); EW[n.info / 1 + k * n.nact] += w; }
    return ev; }
  // The seat acts by p. Every other deal also explores odd actions, so that rare situations are learnt too; the ratio
  // p / q takes that exploration back out of both the learning weight and the value returned.
  float u = c.r.unit(), U = 1.f / n.nact; int a = 0; float p, q; for (;; a++) { p = (1 - tremble) * s[a] + tremble * U; q = (1 - c.ex) * p + c.ex * U; if (a == n.nact - 1 || (u -= q) < 0) break; }
  const float ratio = p / q; return ratio * pre(c, n.child[a], w * ratio, reach);
}
static void work(int t) {
  Ctx c(1000 + t); int nb = T.boards.size();
  while (!stopAll) { for (int rep = 0; rep < 256; rep++) { c.ex = rep & 1 ? .12f : 0;
      int b = c.r.below(nb); c.bd = &T.boards[b]; c.rk = &T.rank[size_t(b) * 1326]; c.rb = &T.riverB[size_t(b) * 1326]; c.fb = &T.flopB[size_t(c.bd->flop) * 1326]; c.tb = &T.turnB[size_t(c.bd->turnIdx) * 1326];
      u64 used = 0; for (int i = 0; i < 5; i++) used |= 1ull << c.bd->c[i];
      for (int i = 0; i < N; i++) { int h; u64 m; do { h = c.r.below(1326); m = 1ull << HA[h] | 1ull << HB[h]; } while (m & used); used |= m; c.hole[i] = h; c.cls[i] = CLS[h]; }
      int root = 0; float w = 1; int first = 0;
      if (LIMP) { int k = c.r.below(N - 2); for (int i = 0; i < k; i++) root = tree[root].child[0]; w = limpP[c.cls[k]]; root = tree[root].child[1]; first = k; if (w < c.r.unit()) continue; w = 1; }
      for (int p = first; p < N; p++) { c.me = p; pre(c, root, w, 1); } }
    deals += 256; }
}
static void scale(float* x, u64 n, float f) { parallel(64, 4, [&](int j, int) { for (u64 i = n / 64 * j, e = j == 63 ? n : n / 64 * (j + 1); i < e; i++) x[i] *= f; }); }

static string cname(int k) { static const char* R = "AKQJT98765432"; int r = k / 13, c = k % 13; string s; if (r == c) return s + R[r] + R[r]; return c > r ? s + R[r] + R[c] + 's' : s + R[c] + R[r] + 'o'; }
static int combos(int k) { int r = k / 13, c = k % 13; return r == c ? 6 : c > r ? 4 : 12; }
static void show(const string& hist) {
  for (auto& n : tree) if (n.type == 0 && n.hist == hist) { double f[5] = {0}, W = 0; for (int k = 0; k < 169; k++) { float* S = PS + n.info + k * n.nact; double t = 0; for (int a = 0; a < n.nact; a++) t += S[a]; if (t <= 0) continue; for (int a = 0; a < n.nact; a++) f[a] += combos(k) * S[a] / t; W += combos(k); }
    printf("  %-34s seat%d ", hist.c_str(), n.who); for (int a = 0; a < n.nact; a++) printf(" %g:%.1f%%", n.to[a], 100 * f[a] / W); printf("\n"); }
}
int main(int argc, char** argv) {
  if (argc < 5) { puts("solve tables.bin out.bin players minutes [open] [normal|limp|nolimp] [threads]"); return 1; }
  N = atoi(argv[3]); double mins = atof(argv[4]); if (argc > 5) OPEN = atof(argv[5]); string mode = argc > 6 ? argv[6] : "normal"; LIMP = mode == "limp"; NOLIMP = mode == "nolimp"; int threads = argc > 7 ? atoi(argv[7]) : 4;
  initCards(); loadTables(T, argv[1], 300000, threads);
  // A loose-passive limper: most playable hands, but the best ones usually raise.
  for (int k = 0; k < 169; k++) { int r = k / 13, c = k % 13, hi = min(r, c), lo = max(r, c); float p = 0; bool s = c > r, pr = r == c; int gap = lo - hi;
    if (pr) p = hi <= 3 ? .1f : hi <= 5 ? .5f : .9f; else if (s) p = hi == 0 ? (lo <= 2 ? .1f : lo <= 4 ? .5f : .9f) : hi <= 3 ? (lo <= 9 ? .85f : .4f) : gap <= 3 && hi <= 9 ? .8f : 0; else p = hi == 0 ? (lo == 1 ? .1f : lo <= 3 ? .5f : lo <= 8 ? .6f : .3f) : hi <= 4 && lo <= 5 ? .75f : gap == 1 && hi <= 7 ? .3f : 0; limpP[k] = p; }
  State s{}; s.inv[N - 2] = .5f; s.inv[N - 1] = 1; s.bet = 1; s.live = (1 << N) - 1; s.toAct = N - 1; s.aggr = -1; grow(s);
  size_t dec = 0; for (auto& n : tree) dec += n.type == 0;
  printf("tree %zu nodes, %zu decisions, %zu shapes, postflop %.2f GB, preflop infos %u\n", tree.size(), dec, shapes.size(), postSize * 4 / 1e9, preInfos); for (auto* x : shapes) if (x->size > 8000000) printf("  big shape n%d pot %.1f stack %.1f nodes %zu\n", x->n, x->pot, x->stack, x->nodes.size()); fflush(stdout);
  if (mins <= 0) return 0;
  PR = (float*)calloc(preInfos, 4); PS = (float*)calloc(preInfos, 4); EV = (float*)calloc(preInfos, 4); EW = (float*)calloc(preInfos, 4); RG = (float*)calloc(postSize, 4); if (!RG) abort();
  vector<thread> ts; for (int t = 0; t < threads; t++) ts.emplace_back(work, t);
  // Discount early play in 40 steps over the first 60% of the run; average only after 25%.
  const int STEPS = 100;
  for (int k = 1; k <= STEPS; k++) { this_thread::sleep_for(chrono::milliseconds(int64_t(mins * 60000 / STEPS)));
    if (k <= 60) { float f = k / (k + 1.f); scale(RG, postSize, f); scale(PR, preInfos, f); if (phase) scale(PS, preInfos, f); }
    if (k == 25) phase = 1; if (k == 60) { memset(EV, 0, 4ull * preInfos); memset(EW, 0, 4ull * preInfos); }
    if (k % 10 == 0) { printf("%d%% %.1fM deals\n", k, deals / 1e6); if (N == 2) { for (auto h : {"", "c", "r2.5", "r2.5,r11", "r2.5,r11,r24"}) show(h); } else if (!LIMP) { string h; for (int i = 0; i < N - 1; i++) { show(h); h += h.empty() ? "f" : ",f"; } } fflush(stdout); } }
  stopAll = true; for (auto& t : ts) t.join();
  FILE* f = fopen(argv[2], "w"); if (!f) abort(); // one JSON object per decision
  vector<bool> seen(preInfos); for (auto& n : tree) if (n.type == 0 && !seen[n.info]) { seen[n.info] = true; fprintf(f, "{\"h\":\"%s\",\"who\":%d,\"to\":[", n.hist.c_str(), n.who); for (int a = 0; a < n.nact; a++) fprintf(f, "%s%g", a ? "," : "", n.to[a]);
    fprintf(f, "],\"s\":["); for (int k = 0; k < 169; k++) { float* S = PS + n.info + k * n.nact; double t = 0; for (int a = 0; a < n.nact; a++) t += S[a]; for (int a = 0; a < n.nact; a++) fprintf(f, "%s%.3g", k + a ? "," : "", t > 0 ? S[a] / t : 1. / n.nact); }
    fprintf(f, "],\"v\":["); for (int k = 0; k < 169; k++) { float w = EW[n.info + k * n.nact]; for (int a = 0; a < n.nact; a++) fprintf(f, "%s%.3f", k + a ? "," : "", w > 0 ? EV[n.info + k * n.nact + a] / w : 0); }
    fprintf(f, "],\"w\":["); for (int k = 0; k < 169; k++) fprintf(f, "%s%.3g", k ? "," : "", EW[n.info + k * n.nact]); fprintf(f, "]}\n"); }
  fclose(f); printf("done %.1fM deals\n", deals / 1e6);
}
