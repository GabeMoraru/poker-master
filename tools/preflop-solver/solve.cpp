// Offline preflop solver for the coach. Deals random hands and boards and lets every seat play
// against the others, before AND after the flop, with Monte Carlo counterfactual regret
// minimisation (external sampling). After the flop, hands are grouped into 200 strength buckets
// per street and a few bet sizes. No rake, no ante, equal stacks. See README.md.
//   solve tables.bin out.bin players millions-of-deals [open=2.5] [mode=normal|limp|nolimp] [threads=all] [seed=1] [stack=100]
#include "cards.h"
// Hands of equal strength against random cards play differently later on (tens want to win a small pot, aces a big one):
// AA to 77 one group of buckets each, 66 to 22 one together, AK and AQ one each, all others one.
static const int GROUPS = 12; static int GROUP[169];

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
  nd.nact = kids.size(); nd.info = S.size; S.size += NB * GROUPS * nd.nact; S.nodes[id] = nd;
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
struct Node { u8 type, who, nact, n, seat[4]; int child[5]; u32 info; float inv[9], pot; u16 live; int shape; u64 base; // type 0 decision, 1 all fold, 2 all-in showdown, 3 flop
  float to[5]; string hist; };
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
  int id = tree.size(); tree.push_back({}); Node nd{}; memcpy(nd.inv, s.inv, sizeof nd.inv); nd.live = s.live; nd.hist = s.hist; for (int i = 0; i < N; i++) nd.pot += s.inv[i];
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
    nd.type = 3; nd.shape = getShape(cnt, nd.pot, STACK - s.bet);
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
// Each deal fixes a board and every opponent's cards, and the player who learns tries K hands of its own against them at
// once: walking the tree costs about the same as for one hand, and every hand learns from every deal.
static const int K = 32;
typedef float Vec[K];
static Tables T; static float *PR, *PS, *RG, *EV, *EW; // preflop regret, strategy sum; postflop regret; action values
static float limpP[169]; static bool averaging = false; static float tremble = .002f;
struct Ctx { Rng r; int hole[9], cls[9], rank[9]; int bucket[3][9]; int me; float ex = 0; // the seats' own cards
  int myCls[K], myRank[K], myBucket[3][K]; Vec weight; Ctx(u64 s) : r(s) {} };                 // the hands the learner tries
static inline void match(const float* reg, int n, float* out) { float s = 0; for (int i = 0; i < n; i++) { out[i] = reg[i] > 0 ? reg[i] : 0; s += out[i]; } if (s > 0) { s = 1 / s; for (int i = 0; i < n; i++) out[i] *= s; } else for (int i = 0; i < n; i++) out[i] = 1.f / n; }
// regret matching for all K hands: s[a][k] from R[at[k] * n + a]
static inline void matchAll(const float* R, const int* at, int n, Vec* s) {
  Vec sum{}; for (int a = 0; a < n; a++) for (int k = 0; k < K; k++) { float x = R[at[k] * n + a]; s[a][k] = x > 0 ? x : 0; sum[k] += s[a][k]; }
  for (int a = 0; a < n; a++) for (int k = 0; k < K; k++) s[a][k] = sum[k] > 0 ? s[a][k] / sum[k] : 1.f / n;
}
static inline void mean(const Vec* s, const Vec* v, int n, float* out) { for (int k = 0; k < K; k++) out[k] = 0; for (int a = 0; a < n; a++) for (int k = 0; k < K; k++) out[k] += s[a][k] * v[a][k]; }
static inline void learn(const Ctx& c, float* R, const int* at, int n, float w, const Vec* v, const float* ev) { for (int a = 0; a < n; a++) for (int k = 0; k < K; k++) R[at[k] * n + a] += w * c.weight[k] * (v[a][k] - ev[k]); }
static inline void fill(float* out, float x) { for (int k = 0; k < K; k++) out[k] = x; }

struct Line { const Node* nd; const Shape* sh; float* R; int myPos; };
// `best`: the strongest hand among the opponents still in, held by `ties` of them
static inline void showdown(const Ctx& c, int best, int ties, float pot, float mine, float* out) { const float share = pot / (ties + 1); for (int k = 0; k < K; k++) out[k] = (c.myRank[k] > best ? pot : c.myRank[k] == best ? share : 0) - mine; }
static void post(Ctx& c, const Line& L, int id, float w, float* out) {
  const PNode& p = L.sh->nodes[id];
  const float mine = L.nd->inv[c.me] + p.extra[L.myPos];
  if (!(p.live >> L.myPos & 1)) return fill(out, -mine);
  if (p.type) { float pot = L.nd->pot; for (int i = 0; i < L.sh->n; i++) pot += p.extra[i];
    if (p.type == 1) return fill(out, pot - mine);
    int best = 0, ties = 0; for (int i = 0; i < L.nd->n; i++) if (i != L.myPos && (p.live >> i & 1)) { int v = c.rank[L.nd->seat[i]]; if (v > best) best = v, ties = 1; else ties += v == best; }
    return showdown(c, best, ties, pot, mine, out); }
  const int n = p.nact; float* R = L.R + p.info;
  if (p.who == L.myPos) { Vec s[5], v[5]; const int* at = c.myBucket[p.street]; matchAll(R, at, n, s); for (int a = 0; a < n; a++) post(c, L, p.child[a], w, v[a]); mean(s, v, n, out); learn(c, R, at, n, w, v, out); return; }
  float s[5]; match(R + c.bucket[p.street][L.nd->seat[p.who]] * n, n, s);
  float u = c.r.unit(); int a = 0; while (a < n - 1 && (u -= s[a]) >= 0) a++;
  post(c, L, p.child[a], w, out);
}
static void pre(Ctx& c, int id, float w, const float* reach, float* out) {
  const Node& n = tree[id]; const int me = c.me; const float mine = n.inv[me];
  if (!(n.live >> me & 1)) return fill(out, -mine);
  if (n.type == 1) return fill(out, n.pot - mine);
  if (n.type == 2) {
    if (n.n == 2) { const float* E = &T.eq2[c.cls[n.seat[0] == me ? n.seat[1] : n.seat[0]] * 169]; for (int k = 0; k < K; k++) out[k] = n.pot * (1 - E[c.myCls[k]]) - mine; return; }
    int best = 0, ties = 0; for (int i = 0; i < N; i++) if (i != me && (n.live >> i & 1)) { int v = c.rank[i]; if (v > best) best = v, ties = 1; else ties += v == best; }
    return showdown(c, best, ties, n.pot, mine, out); }
  if (n.type == 3) { Line L{&n, shapes[n.shape], RG + n.base, 0}; for (int i = 0; i < n.n; i++) if (n.seat[i] == me) L.myPos = i;
    return post(c, L, 0, w, out); }
  const int na = n.nact; float* R = PR + n.info;
  if (n.who == me) { Vec s[5], v[5]; matchAll(R, c.myCls, na, s);
    for (int a = 0; a < na; a++) { Vec on; for (int k = 0; k < K; k++) on[k] = reach[k] * s[a][k]; pre(c, n.child[a], w, on, v[a]); }
    mean(s, v, na, out); learn(c, R, c.myCls, na, w, v, out);
    if (averaging) for (int k = 0; k < K; k++) { const int at = n.info + c.myCls[k] * na; const float x = w * c.weight[k]; for (int a = 0; a < na; a++) { PS[at + a] += x * (reach[k] + 1e-6f) * s[a][k]; EV[at + a] += x * (v[a][k] + mine); } EW[at] += x; }
    return; }
  // The seat acts by p. Every other deal also explores odd actions, so that rare situations are learnt too; the ratio
  // p / q takes that exploration back out of both the learning weight and the value returned.
  float s[5]; match(R + c.cls[n.who] * na, na, s);
  float u = c.r.unit(), U = 1.f / na; int a = 0; float p, q; for (;; a++) { p = (1 - tremble) * s[a] + tremble * U; q = (1 - c.ex) * p + c.ex * U; if (a == na - 1 || (u -= q) < 0) break; }
  const float ratio = p / q; pre(c, n.child[a], w * ratio, reach, out); for (int k = 0; k < K; k++) out[k] *= ratio;
}
// The learner's hands avoid the board and all nine seats' cards, its own seat's included: that is as good as dealing them
// first, since every order of the cards is equally likely.
static void deal(Ctx& c, int b) {
  const u16* rk = &T.rank[size_t(b) * 1326]; const Board& bd = T.boards[b];
  const u8* B[3] = {&T.flopB[size_t(bd.flop) * 1326], &T.turnB[size_t(bd.turnIdx) * 1326], &T.riverB[size_t(b) * 1326]};
  u64 used = 0; for (int x : bd.c) used |= 1ull << x;
  int left[52], n = 0; for (int x = 0; x < 52; x++) if (!(used >> x & 1)) left[n++] = x;
  auto draw = [&] { swap(left[c.r.below(n)], left[n - 1]); return left[--n]; };
  for (int i = 0; i < N; i++) { int x = draw(), h = handIdx(x, draw()); c.hole[i] = h; c.cls[i] = CLS[h]; c.rank[i] = rk[h]; for (int s = 0; s < 3; s++) c.bucket[s][i] = B[s][h] + NB * GROUP[CLS[h]]; }
  for (int k = 0; k < K; k++) { int x = c.r.below(n), y = c.r.below(n - 1); y += y >= x; int h = handIdx(left[x], left[y]); c.myCls[k] = CLS[h]; c.myRank[k] = rk[h]; for (int s = 0; s < 3; s++) c.myBucket[s][k] = B[s][h] + NB * GROUP[CLS[h]]; }
}
static void work(Ctx& c, int count) {
  Vec one, out; fill(one, 1); fill(c.weight, 1);
  for (int i = 0; i < count; i++) { c.ex = i & 1 ? .12f : 0; deal(c, c.r.below(T.boards.size()));
    int root = 0, first = 0;
    if (LIMP) { int k = c.r.below(N - 2); for (int j = 0; j < k; j++) root = tree[root].child[0]; root = tree[root].child[1]; first = k + 1;
      // the limper learns with each hand as often as it limps with it; the others learn when its own cards limp
      c.me = k; for (int j = 0; j < K; j++) c.weight[j] = limpP[c.myCls[j]]; pre(c, root, 1, one, out); fill(c.weight, 1);
      if (limpP[c.cls[k]] < c.r.unit()) continue; }
    for (int p = first; p < N; p++) { c.me = p; pre(c, root, 1, one, out); } }
}
static void scale(float* x, u64 n, float f) { parallel(64, 4, [&](int j, int) { for (u64 i = n / 64 * j, e = j == 63 ? n : n / 64 * (j + 1); i < e; i++) x[i] *= f; }); }

static int combos(int k) { int r = k / 13, c = k % 13; return r == c ? 6 : c > r ? 4 : 12; }
static void show(const string& hist) {
  for (auto& n : tree) if (n.type == 0 && n.hist == hist) { double f[5] = {0}, W = 0; for (int k = 0; k < 169; k++) { float* S = PS + n.info + k * n.nact; double t = 0; for (int a = 0; a < n.nact; a++) t += S[a]; if (t <= 0) continue; for (int a = 0; a < n.nact; a++) f[a] += combos(k) * S[a] / t; W += combos(k); }
    printf("  %-34s seat%d ", hist.c_str(), n.who); for (int a = 0; a < n.nact; a++) printf(" %g:%.1f%%", n.to[a], 100 * f[a] / W); printf("\n"); }
}
int main(int argc, char** argv) {
  if (argc < 5) { puts("solve tables.bin out.bin players millions-of-deals [open] [normal|limp|nolimp] [threads] [seed] [stack]"); return 1; }
  N = atoi(argv[3]); double millions = atof(argv[4]); const time_t began = time(0); if (argc > 5) OPEN = atof(argv[5]); string mode = argc > 6 ? argv[6] : "normal"; LIMP = mode == "limp"; NOLIMP = mode == "nolimp"; int threads = argc > 7 ? atoi(argv[7]) : thread::hardware_concurrency(), seed = argc > 8 ? atoi(argv[8]) : 1; if (argc > 9) STACK = atof(argv[9]);
  for (int k = 0; k < 169; k++) { int r = k / 13, c = k % 13; GROUP[k] = r == c ? min(9, r + 1) : min(r, c) == 0 && max(r, c) == 1 ? 10 : min(r, c) == 0 && max(r, c) == 2 ? 11 : 0; }
  initCards(); loadTables(T, argv[1], 300000, threads);
  // A loose-passive limper: most playable hands, but the best ones usually raise.
  for (int k = 0; k < 169; k++) { int r = k / 13, c = k % 13, hi = min(r, c), lo = max(r, c); float p = 0; bool s = c > r, pr = r == c; int gap = lo - hi;
    if (pr) p = hi <= 3 ? .1f : hi <= 5 ? .5f : .9f; else if (s) p = hi == 0 ? (lo <= 2 ? .1f : lo <= 4 ? .5f : .9f) : hi <= 3 ? (lo <= 9 ? .85f : .4f) : gap <= 3 && hi <= 9 ? .8f : 0; else p = hi == 0 ? (lo == 1 ? .1f : lo <= 3 ? .5f : lo <= 8 ? .6f : .3f) : hi <= 4 && lo <= 5 ? .75f : gap == 1 && hi <= 7 ? .3f : 0; limpP[k] = p; }
  State s{}; s.inv[N - 2] = .5f; s.inv[N - 1] = 1; s.bet = 1; s.live = (1 << N) - 1; s.toAct = N - 1; s.aggr = -1; grow(s);
  size_t dec = 0; for (auto& n : tree) dec += n.type == 0;
  printf("tree %zu nodes, %zu decisions, %zu shapes, postflop %.2f GB, preflop infos %u\n", tree.size(), dec, shapes.size(), postSize * 4 / 1e9, preInfos); for (auto* x : shapes) if (x->size > 80000000) printf("  big shape n%d pot %.1f stack %.1f nodes %zu\n", x->n, x->pot, x->stack, x->nodes.size()); fflush(stdout);
  if (millions <= 0) return 0;
  PR = (float*)calloc(preInfos, 4); PS = (float*)calloc(preInfos, 4); EV = (float*)calloc(preInfos, 4); EW = (float*)calloc(preInfos, 4); RG = (float*)calloc(postSize, 4); if (!RG) abort();
  // Discount early play in 40 steps over the first 60% of the run; average only after 25%.
  const int STEPS = 100; const int blocks = max(1, int(millions * 1e6 / STEPS / 1000)); vector<Ctx> seats; for (int t = 0; t < threads; t++) seats.emplace_back(seed * 1000 + t);
  for (int k = 1; k <= STEPS; k++) { parallel(blocks, threads, [&](int, int t) { work(seats[t], 1000); });
    if (k <= 60) { float f = k / (k + 1.f); scale(RG, postSize, f); scale(PR, preInfos, f); if (averaging) scale(PS, preInfos, f); }
    if (k == 25) averaging = true; if (k == 60) { memset(EV, 0, 4ull * preInfos); memset(EW, 0, 4ull * preInfos); }
    if (k % 10 == 0) { printf("%d%% %.1f min\n", k, (time(0) - began) / 60.); if (N == 2) { for (auto h : {"", "c", "r2.5", "r2.5,r11", "r2.5,r11,r24"}) show(h); } else if (!LIMP) { string h; for (int i = 0; i < N - 1; i++) { show(h); h += h.empty() ? "f" : ",f"; } } fflush(stdout); } }
  FILE* f = fopen(argv[2], "w"); if (!f) abort(); // one JSON object per decision
  vector<bool> seen(preInfos); for (auto& n : tree) if (n.type == 0 && !seen[n.info]) { seen[n.info] = true; fprintf(f, "{\"h\":\"%s\",\"who\":%d,\"to\":[", n.hist.c_str(), n.who); for (int a = 0; a < n.nact; a++) fprintf(f, "%s%g", a ? "," : "", n.to[a]);
    fprintf(f, "],\"s\":["); for (int k = 0; k < 169; k++) { float* S = PS + n.info + k * n.nact; double t = 0; for (int a = 0; a < n.nact; a++) t += S[a]; for (int a = 0; a < n.nact; a++) fprintf(f, "%s%.3g", k + a ? "," : "", t > 0 ? S[a] / t : 1. / n.nact); }
    fprintf(f, "],\"v\":["); for (int k = 0; k < 169; k++) { float w = EW[n.info + k * n.nact]; for (int a = 0; a < n.nact; a++) fprintf(f, "%s%.3f", k + a ? "," : "", w > 0 ? EV[n.info + k * n.nact + a] / w : 0); }
    fprintf(f, "],\"w\":["); for (int k = 0; k < 169; k++) fprintf(f, "%s%.3g", k ? "," : "", EW[n.info + k * n.nact]); fprintf(f, "]}\n"); }
  fclose(f); printf("done in %.1f min\n", (time(0) - began) / 60.);
}
