// Works out the ruins corner's shadows and sky shade in advance (story 167). build_ruins_corner.mjs compiles and runs it:
//   bake_ruins_light stone.f32 ground.f32 solids.f32 outdir height,compass height,compass height,compass
// Input: three corners a triangle, 9 floats a corner: place, direction, light picture u v (0..1), piece number;
// and the shapes he can stand on, 4 floats each: x, z, radius, top.
// Output: outdir/stone.raw and outdir/ground.raw, four grey 1024x1024 pictures each: one per light, then the sky.
// And outdir/bodies.raw, three 256x256 pictures over the ground's square, one per light: how much of a person
// standing there the light reaches.
// 255 = no shade. Only stone blocks light. The same input gives the same pictures.
#include <algorithm>
#include <array>
#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <string>
#include <thread>
#include <vector>

struct Vec { float x, y, z; };
static Vec operator+(Vec a, Vec b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
static Vec operator-(Vec a, Vec b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
static Vec operator*(Vec a, float s) { return {a.x * s, a.y * s, a.z * s}; }
static float dot(Vec a, Vec b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static Vec cross(Vec a, Vec b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
static Vec normalize(Vec a) { return a * (1 / std::sqrt(dot(a, a))); }

struct Corner { Vec place, normal; float u, v, piece; };
struct Solid { float x, z, radius, top; };

// Every row of a file of floats; T holds nothing but floats.
template <class T>
static std::vector<T> load(const char* path) {
  std::vector<T> rows;
  FILE* file = std::fopen(path, "rb");
  if (!file) return rows;
  T row;
  while (std::fread(&row, sizeof row, 1, file) == 1) rows.push_back(row);
  std::fclose(file);
  return rows;
}

// ---------- the stones, as a tree of boxes ----------
struct Triangle { Vec a, edge1, edge2, centre; };
struct Node { float lo[3], hi[3]; int right, start, count; };  // count 0: a branch, its left child is the next node

static std::vector<Triangle> triangles;
static std::vector<Node> nodes;

static void grow(Node& box, const Triangle& t) {
  for (const Vec& p : {t.a, t.a + t.edge1, t.a + t.edge2}) {
    for (int k = 0; k < 3; k++) {
      box.lo[k] = std::min(box.lo[k], (&p.x)[k]);
      box.hi[k] = std::max(box.hi[k], (&p.x)[k]);
    }
  }
}

static float area(const Node& box) {
  const float x = box.hi[0] - box.lo[0], y = box.hi[1] - box.lo[1], z = box.hi[2] - box.lo[2];
  return x * y + y * z + z * x;
}

static void sortAlong(int axis, int start, int count) {
  std::sort(triangles.begin() + start, triangles.begin() + start + count,
            [axis](const Triangle& a, const Triangle& b) { return (&a.centre.x)[axis] < (&b.centre.x)[axis]; });
}

static const Node EMPTY{{1e9f, 1e9f, 1e9f}, {-1e9f, -1e9f, -1e9f}, -1, 0, 0};

// Splits where the two halves' surfaces, times their triangles, come out smallest: rays then test far fewer.
static int build(int start, int count) {
  Node node = EMPTY;
  node.start = start;
  node.count = count;
  for (int i = start; i < start + count; i++) grow(node, triangles[i]);
  const int me = static_cast<int>(nodes.size());
  nodes.push_back(node);
  if (count <= 4) return me;
  int axis = 0;
  int left = count / 2;
  float best = 1e30f;
  std::vector<float> behind(count);  // the area of everything from i on
  for (int k = 0; k < 3; k++) {
    sortAlong(k, start, count);
    Node box = EMPTY;
    for (int i = count - 1; i > 0; i--) {
      grow(box, triangles[start + i]);
      behind[i] = area(box);
    }
    box = EMPTY;
    for (int i = 1; i < count; i++) {
      grow(box, triangles[start + i - 1]);
      const float cost = area(box) * i + behind[i] * (count - i);
      if (cost < best) {
        best = cost;
        axis = k;
        left = i;
      }
    }
  }
  sortAlong(axis, start, count);
  build(start, left);
  const int right = build(start + left, count - left);
  nodes[me].right = right;
  nodes[me].count = 0;
  return me;
}

// What a ray meets between tmin and tmax: 0 nothing, 1 a front, -1 a back. `nearest` looks for the first one, else any.
static int trace(Vec origin, Vec dir, float tmin, float tmax, bool nearest) {
  const float inverse[3] = {1 / dir.x, 1 / dir.y, 1 / dir.z};
  int stack[64];
  int depth = 0;
  int found = 0;
  stack[depth++] = 0;
  while (depth) {
    const int index = stack[--depth];
    const Node& node = nodes[index];
    float enter = tmin;
    float leave = tmax;
    for (int k = 0; k < 3; k++) {
      const float t0 = (node.lo[k] - (&origin.x)[k]) * inverse[k];
      const float t1 = (node.hi[k] - (&origin.x)[k]) * inverse[k];
      enter = std::max(enter, std::min(t0, t1));
      leave = std::min(leave, std::max(t0, t1));
    }
    if (enter > leave) continue;
    if (!node.count) {
      stack[depth++] = index + 1;
      stack[depth++] = node.right;
      continue;
    }
    for (int j = node.start; j < node.start + node.count; j++) {
      const Triangle& tri = triangles[j];
      const Vec p = cross(dir, tri.edge2);
      const float det = dot(tri.edge1, p);
      if (std::fabs(det) < 1e-12f) continue;
      const Vec s = origin - tri.a;
      const float u = dot(s, p) / det;
      if (u < 0 || u > 1) continue;
      const Vec q = cross(s, tri.edge1);
      const float v = dot(dir, q) / det;
      if (v < 0 || u + v > 1) continue;
      float t = dot(tri.edge2, q) / det;
      if (det < 0) t += 1e-4f;  // a two-sided disc counts as its front
      if (t <= tmin || t >= tmax) continue;
      found = det < 0 ? -1 : 1;
      if (!nearest) return found;
      tmax = t;
    }
  }
  return found;
}

// ---------- the pictures ----------
constexpr int SIZE = 1024;
constexpr int LIGHTS = 3;
constexpr int PLANES = LIGHTS + 1;  // the sky last
constexpr int LIGHT_RAYS = 144;
constexpr int SKY_RAYS = 400;
constexpr float CONE = 1.6f;    // degrees round a light, for soft edges
constexpr float LIFT = 0.012f;  // metres off the surface where rays start
constexpr float NEAR = 0.3f;    // metres: a back met this close means the spot is inside another stone
constexpr int GAP = 4;          // pixels between pieces (packCharts)
constexpr float PI = 3.14159265358979f;

struct Spot { Vec place, normal; int piece = -1; };  // piece -1: no surface at this pixel
using Planes = std::array<std::vector<uint8_t>, PLANES>;

// Which surface point each pixel shows; a pixel up to 1.5 outside a triangle takes the nearest point on its edge.
static std::vector<Spot> spots(const std::vector<Corner>& corners) {
  std::vector<Spot> out(SIZE * SIZE);
  std::vector<float> best(SIZE * SIZE, 1e9f);
  for (size_t i = 0; i + 2 < corners.size(); i += 3) {
    const Corner &A = corners[i], &B = corners[i + 1], &C = corners[i + 2];
    const float ax = A.u * SIZE, ay = A.v * SIZE;
    const float bx = B.u * SIZE, by = B.v * SIZE;
    const float cx = C.u * SIZE, cy = C.v * SIZE;
    const float area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (std::fabs(area) < 1e-9f) continue;
    const int x0 = std::max(0, static_cast<int>(std::floor(std::min({ax, bx, cx}) - 1.5f)));
    const int x1 = std::min(SIZE - 1, static_cast<int>(std::ceil(std::max({ax, bx, cx}) + 1.5f)));
    const int y0 = std::max(0, static_cast<int>(std::floor(std::min({ay, by, cy}) - 1.5f)));
    const int y1 = std::min(SIZE - 1, static_cast<int>(std::ceil(std::max({ay, by, cy}) + 1.5f)));
    for (int y = y0; y <= y1; y++) {
      for (int x = x0; x <= x1; x++) {
        const float px = x + 0.5f, py = y + 0.5f;
        float w1 = ((px - ax) * (cy - ay) - (cx - ax) * (py - ay)) / area;
        float w2 = ((bx - ax) * (py - ay) - (px - ax) * (by - ay)) / area;
        float w0 = std::max(0.f, 1 - w1 - w2);
        w1 = std::max(0.f, w1);
        w2 = std::max(0.f, w2);
        const float sum = w0 + w1 + w2;
        w0 /= sum;
        w1 /= sum;
        w2 /= sum;
        const float ex = w0 * ax + w1 * bx + w2 * cx - px;
        const float ey = w0 * ay + w1 * by + w2 * cy - py;
        const float far = ex * ex + ey * ey;
        const int k = y * SIZE + x;
        if (far > 2.3f || far >= best[k]) continue;
        best[k] = far;
        out[k] = {A.place * w0 + B.place * w1 + C.place * w2,
                  normalize(A.normal * w0 + B.normal * w1 + C.normal * w2),
                  static_cast<int>(A.piece)};
      }
    }
  }
  return out;
}

// Copies into each pixel in `want` a done neighbour (of its own piece, if ownPiece), one ring a pass.
// A copy, not a mean: the long runs it leaves pack far smaller. The pictures are `size` pixels each way.
static void spread(Planes& planes, std::vector<Spot>& at, std::vector<char>& done, std::vector<char> want,
                   bool ownPiece, int passes, int size = SIZE) {
  const int around[8][2] = {{-1, 0}, {1, 0}, {0, -1}, {0, 1}, {-1, -1}, {1, -1}, {-1, 1}, {1, 1}};  // nearest first
  for (int pass = 0; pass < passes; pass++) {
    std::vector<std::pair<int, int>> filled;  // pixel, the neighbour it copied
    for (int k = 0; k < size * size; k++) {
      if (!want[k]) continue;
      for (const auto& step : around) {
        const int x = k % size + step[0], y = k / size + step[1];
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const int j = y * size + x;
        if (!done[j] || (ownPiece && at[j].piece != at[k].piece)) continue;
        for (auto& plane : planes) plane[k] = plane[j];
        filled.push_back({k, j});
        break;
      }
    }
    if (filled.empty()) return;
    for (const auto& [k, j] : filled) {  // after the pass, so a ring doesn't feed itself
      done[k] = 1;
      want[k] = 0;
      at[k].piece = at[j].piece;
    }
  }
}

static float random01(uint32_t& seed) {
  seed ^= seed << 13;
  seed ^= seed >> 17;
  seed ^= seed << 5;
  return (seed >> 8) / 16777216.f;
}

// A direction in the soft cone round a light: `radius` out from its middle, `angle` round it.
static Vec coneRay(Vec dir, float radius, float angle) {
  const Vec a = normalize(cross({0, 1, 0}, dir));
  const Vec b = cross(dir, a);
  return normalize(dir + a * (radius * std::cos(angle)) + b * (radius * std::sin(angle)));
}

// ---------- the hero: how much of a body standing at a place each light reaches ----------
constexpr int BODIES = 256;     // pixels each way over the ground's square: 19 cm a pixel, finer than a body
constexpr int BODY_RAYS = 144;  // as many as a surface gets
constexpr float REACH = 4.2f;   // metres above the ground: he can't stand higher
constexpr float FEET = 0.273f;  // metres past an edge his feet hold: physics.js getSupportHeight
constexpr float GIRTH = 0.35f;  // metres: a body's radius
constexpr float SHINS = 0.3f;   // metres above where he stands: a body's lowest point worth lighting
constexpr float HEAD = 1.9f;    // metres above where he stands: the top of his head

// True inside a wall or a column: looking sideways meets a back. (One look alone can meet the mortar
// in a joint first, which counts as a front.)
static bool buried(Vec from) {
  for (int side = 0; side < 4; side++) {
    const float turn = side * PI / 2 + 0.1f;
    if (trace(from, {std::sin(turn), 1e-6f, std::cos(turn)}, 0, 1e9f, true) < 0) return true;
  }
  return false;
}

// The height he stands at, by the game's own rule: the highest shape he can stand on that holds his feet, else the ground.
static float standing(Vec ground, const std::vector<Solid>& solids) {
  float best = ground.y;
  for (const Solid& s : solids) {
    if (std::hypot(ground.x - s.x, ground.z - s.z) <= s.radius + FEET && s.top <= ground.y + REACH) best = std::max(best, s.top);
  }
  return best;
}

// The share of the body on `feet` that the light reaches, 0..1; -1 if every ray starts inside a stone.
static float bodyShare(Vec feet, Vec dir, uint32_t seed) {
  const float cone = std::tan(CONE * PI / 180);
  const float shift = random01(seed);
  int counted = 0, lit = 0;
  for (int r = 0; r < BODY_RAYS; r++) {
    // spread evenly through the cylinder: golden angle round it, another irrational step up it
    const float out = std::sqrt((r + shift) / BODY_RAYS) * GIRTH;
    const float round = (r * 0.381966f + shift) * 2 * PI;
    const float up = SHINS + (HEAD - SHINS) * std::fmod(r * 0.7548777f + shift, 1.f);
    const float radius = std::sqrt(random01(seed)) * cone;
    const float angle = random01(seed) * 2 * PI;
    const Vec from = feet + Vec{out * std::cos(round), up, out * std::sin(round)};
    const int met = buried(from) ? -1 : trace(from, coneRay(dir, radius, angle), 0.002f, 1e9f, true);
    counted += met >= 0;
    lit += met == 0;
  }
  return counted ? lit / float(counted) : -1;
}

// Writes the body pictures, one plane per light. `ground` is what spots() gives for the ground.
static bool bakeBodies(const std::vector<Spot>& ground, const std::vector<Solid>& solids, const Vec* lights, unsigned cores,
                       const std::string& path) {
  Planes planes;  // one more than the lights: spread() copies every plane
  for (auto& plane : planes) plane.assign(BODIES * BODIES, 255);
  std::vector<char> done(BODIES * BODIES, 1), hidden(BODIES * BODIES, 0);
  std::atomic<int> nextRow{0};
  auto work = [&] {
    for (int y; (y = nextRow++) < BODIES;) {
      for (int x = 0; x < BODIES; x++) {
        const int k = y * BODIES + x;
        constexpr int STEP = SIZE / BODIES;  // the ground pixel in the middle of this one is close enough
        const Vec place = ground[(y * STEP + STEP / 2) * SIZE + x * STEP + STEP / 2].place;
        const Vec feet{place.x, standing(place, solids), place.z};
        for (int l = 0; l < LIGHTS; l++) {
          const float share = bodyShare(feet, lights[l], (k * LIGHTS + l) * 2654435761u + 7);
          if (share < 0) hidden[k] = 1, done[k] = 0;
          else planes[l][k] = static_cast<uint8_t>(std::lround(share * 255));
        }
      }
    }
  };
  std::vector<std::thread> threads;
  for (unsigned t = 0; t < cores; t++) threads.emplace_back(work);
  for (auto& thread : threads) thread.join();
  // deep inside a column: the neighbour's value, so smooth sampling never darkens someone beside it
  std::vector<Spot> at(BODIES * BODIES);
  spread(planes, at, done, hidden, false, BODIES, BODIES);
  FILE* file = std::fopen(path.c_str(), "wb");
  if (!file) return false;
  for (int l = 0; l < LIGHTS; l++) {
    if (std::fwrite(planes[l].data(), 1, planes[l].size(), file) != planes[l].size()) return false;
  }
  return !std::fclose(file);
}

int main(int argc, char** argv) {
  if (argc != 5 + LIGHTS) {
    std::fprintf(stderr, "usage: %s stone.f32 ground.f32 solids.f32 outdir height,compass x%d\n", argv[0], LIGHTS);
    return 1;
  }
  const std::vector<Corner> stone = load<Corner>(argv[1]);
  const std::vector<Corner> ground = load<Corner>(argv[2]);
  const std::vector<Solid> solids = load<Solid>(argv[3]);
  if (stone.empty() || ground.empty() || solids.empty()) {
    std::fprintf(stderr, "no shapes to read\n");
    return 1;
  }
  Vec lights[LIGHTS];  // toward each light
  for (int l = 0; l < LIGHTS; l++) {
    float height, compass;
    if (std::sscanf(argv[5 + l], "%f,%f", &height, &compass) != 2) return 1;
    height *= PI / 180;
    compass *= PI / 180;
    lights[l] = {std::sin(compass) * std::cos(height), std::sin(height), std::cos(compass) * std::cos(height)};
  }
  for (size_t i = 0; i + 2 < stone.size(); i += 3) {
    const Vec a = stone[i].place, b = stone[i + 1].place, c = stone[i + 2].place;
    triangles.push_back({a, b - a, c - a, (a + b + c) * (1 / 3.f)});
  }
  build(0, static_cast<int>(triangles.size()));

  const auto began = std::chrono::steady_clock::now();
  const float cone = std::tan(CONE * PI / 180);
  const unsigned cores = std::max(3u, std::thread::hardware_concurrency()) - 2;  // leave the computer usable
  for (const bool onStone : {true, false}) {
    std::vector<Spot> at = spots(onStone ? stone : ground);
    Planes planes;
    for (auto& plane : planes) plane.assign(SIZE * SIZE, 255);
    std::vector<char> done(SIZE * SIZE, 0);
    std::vector<char> inside(SIZE * SIZE, 0);
    std::atomic<int> nextRow{0};
    auto work = [&] {
      for (int y; (y = nextRow++) < SIZE;) {
        for (int x = 0; x < SIZE; x++) {
          const int k = y * SIZE + x;
          const Spot& spot = at[k];
          if (spot.piece < 0) continue;
          done[k] = 1;
          uint32_t seed = k * 2654435761u + 7;
          auto random = [&seed] { return random01(seed); };
          const Vec origin = spot.place + spot.normal * LIFT;
          const Vec side = std::fabs(spot.normal.y) < 0.9f ? Vec{0, 1, 0} : Vec{1, 0, 0};
          const Vec X = normalize(cross(side, spot.normal));
          const Vec Y = cross(spot.normal, X);
          const float shiftRadius = random();
          const float shiftAngle = random();
          for (int l = 0; l < LIGHTS; l++) {
            const Vec dir = lights[l];
            if (onStone && dot(spot.normal, dir) < -0.08f) {  // faces away
              planes[l][k] = 0;
              continue;
            }
            int hits = 0;
            for (int r = 0; r < LIGHT_RAYS; r++) {
              const float radius = std::sqrt((r + shiftRadius) / LIGHT_RAYS) * cone;
              const float angle = (r * 0.381966f + shiftAngle) * 2 * PI;  // golden angle
              hits += trace(origin, coneRay(dir, radius, angle), onStone ? 0.05f : 0.002f, 1e9f, false) != 0;
            }
            planes[l][k] = static_cast<uint8_t>(std::lround((1 - hits / float(LIGHT_RAYS)) * 255));
          }
          int hits = 0;
          int backs = 0;
          for (int r = 0; r < SKY_RAYS; r++) {
            const float u = (r + shiftRadius) / SKY_RAYS;
            const float angle = (r * 0.381966f + shiftAngle) * 2 * PI;
            const float radius = std::sqrt(u);
            const Vec ray = normalize(X * (radius * std::cos(angle)) + Y * (radius * std::sin(angle)) +
                                      spot.normal * std::sqrt(1 - u));
            const int close = onStone ? trace(origin, ray, 0.002f, NEAR, true) : 0;
            backs += close < 0;
            hits += close || trace(origin, ray, onStone ? NEAR : 0.002f, 1e9f, false);
          }
          planes[LIGHTS][k] = static_cast<uint8_t>(std::lround((1 - hits / float(SKY_RAYS)) * 255));
          inside[k] = backs > SKY_RAYS / 2;
        }
      }
    };
    std::vector<std::thread> threads;
    for (unsigned t = 0; t < cores; t++) threads.emplace_back(work);
    for (auto& thread : threads) thread.join();

    // a spot inside another stone isn't a real surface: it takes its piece's good neighbours
    long buried = 0;
    for (int k = 0; k < SIZE * SIZE; k++) {
      if (inside[k]) {
        done[k] = 0;
        buried++;
      }
    }
    spread(planes, at, done, inside, true, SIZE);
    // then every piece's edge spreads into the gap, so the game's sampling never reads a bare pixel
    std::vector<char> bare(SIZE * SIZE, 0);
    long covered = 0;
    for (int k = 0; k < SIZE * SIZE; k++) {
      bare[k] = at[k].piece < 0;
      covered += !bare[k];
    }
    spread(planes, at, done, bare, false, GAP);

    const std::string path = std::string(argv[4]) + (onStone ? "/stone.raw" : "/ground.raw");
    FILE* file = std::fopen(path.c_str(), "wb");
    if (!file) return 1;
    for (const auto& plane : planes) {
      if (std::fwrite(plane.data(), 1, plane.size(), file) != plane.size()) return 1;
    }
    if (std::fclose(file)) return 1;
    std::printf("%s: %ld pixels of surface, %ld of them inside a stone\n", onStone ? "stone" : "ground", covered, buried);
  }
  if (!bakeBodies(spots(ground), solids, lights, cores, std::string(argv[4]) + "/bodies.raw")) return 1;
  const double seconds = std::chrono::duration<double>(std::chrono::steady_clock::now() - began).count();
  std::printf("light: %zu triangles of stone, %.1f s\n", triangles.size(), seconds);
  return 0;
}
