/** The glow in one pass: inner light, edge line, bloom, band and (light theme) the white wash. */
export const VOICE_GLOW_SKSL = `
uniform float2 uSize;
uniform float4 uLobes[7];
uniform float4 uColors[7];
uniform float4 uBand[4];
uniform float4 uRange;
uniform float uBloom;
uniform float3 uLayers;
uniform float4 uBandShape;
uniform float2 uSplit;
uniform float3 uWash;
uniform float uDark;

const float BLUR = 5.25;

float4 over(float4 src, float4 dst) { return src + dst * (1.0 - src.a); }

float ellipse(float2 p, float2 r) { return length(p / max(r, float2(0.01))); }

// 1 at the centre, 0.5 at mid, tail at 0.85 (when not negative), 0 at the edge.
float maskAlpha(float d, float mid, float tail) {
  if (d >= 1.0) return 0.0;
  if (d <= mid) return mix(1.0, 0.5, d / mid);
  if (tail < 0.0) return mix(0.5, 0.0, (d - mid) / (1.0 - mid));
  if (d <= 0.85) return mix(0.5, tail, (d - mid) / (0.85 - mid));
  return mix(tail, 0.0, (d - 0.85) / 0.15);
}

float4 lobes(float2 p, float2 grow, float bottom, float fadeStop, float alpha) {
  float4 col = float4(0.0);
  for (int i = 6; i >= 0; i--) {
    float4 l = uLobes[i];
    float d = ellipse(p - float2(l.x, bottom), l.yz * grow);
    float a = alpha * max(0.0, 1.0 - d / fadeStop);
    col = over(float4(uColors[i].rgb, 1.0) * a, col);
  }
  return col;
}

// Height of the band's line at x (y grows downwards).
float bandY(float x) {
  float t = clamp((x - uRange.x) / max(1.0, uRange.y), -1.0, 1.0);
  float s = 0.9 * (t < 0.0 ? 0.88 : 1.12);
  float v = exp(-pow(abs(t) / s + 0.0001, 1.55));
  float end = exp(-pow(1.0 / s, 1.55));
  float bell = max(0.0, (v - end) / (1.0 - end));
  float edge = (x < uRange.x ? uRange.x : uSize.x - uRange.x) + 27.5;
  float start = edge * 0.42;
  float u = clamp((abs(x - uRange.x) - start) / max(1.0, edge - start), 0.0, 1.0);
  return uSize.y + 62.5 - uBandShape.x * (bell + uBandShape.w * pow(u + 0.0001, 2.7));
}

float softStep(float x) { return 1.0 / (1.0 + exp(-clamp(x, -20.0, 20.0))); }

// A stroke of half width hw, blurred by sigma, seen from distance d.
float stroke(float d, float hw, float sigma) {
  float k = 1.7 / sigma;
  return softStep((d + hw) * k) - softStep((d - hw) * k);
}

float4 ridge(float2 p, float2 offset, float3 color, float alpha) {
  float x = p.x - offset.x;
  float y = bandY(x);
  float slope = (bandY(x + 1.0) - bandY(x - 1.0)) * 0.5;
  float d = abs(p.y - offset.y - y) / sqrt(1.0 + slope * slope);
  float hw = uBandShape.z;
  float rest = (1.0 - alpha * 0.16 * stroke(d, hw, BLUR))
    * (1.0 - alpha * 0.2 * stroke(d, hw * 0.72, BLUR))
    * (1.0 - alpha * 0.26 * stroke(d, hw * 0.46, BLUR))
    * (1.0 - alpha * 0.34 * stroke(d, hw * 0.22, BLUR));
  return float4(color, 1.0) * (1.0 - rest);
}

half4 main(float2 p) {
  float2 c = float2(uRange.x, uSize.y);
  float up = uSize.y - p.y;
  float range = ellipse(p - c, uRange.yz);
  float4 col = float4(0.0);

  // Inner light, close to the edge.
  float inner = maskAlpha(range, 0.45, 0.3) * max(0.0, 1.0 - up / 35.0);
  if (inner > 0.0) col = lobes(p, float2(0.9), uSize.y, 0.77, 0.46) * inner * uLayers.x;

  // The bright line along the edge.
  float line = maskAlpha(range, 0.45, -1.0) * (1.0 - smoothstep(0.8, 1.8, up));
  if (line > 0.0) col = over(lobes(p, float2(1.0), uSize.y + 2.0, 0.77, 1.0) * line * uLayers.y, col);

  float bloom = maskAlpha(ellipse(p - c, float2(uRange.w, uBloom)), 0.35, -1.0);
  if (bloom > 0.0) {
    col = over(lobes(p, float2(1.15, 1.5), uSize.y, 0.79, mix(0.7, 0.9, uDark)) * bloom * uLayers.z, col);
  }

  float a = uBandShape.y;
  if (a > 0.002) {
    float d = abs(p.y - bandY(p.x));
    col = over(float4(uBand[0].rgb, 1.0) * (a * 0.3 * stroke(d, uBandShape.z * 2.2, BLUR * 3.0)), col);
    col = over(ridge(p, float2(uSplit.x, -uSplit.y), uBand[1].rgb, a), col);
    col = over(ridge(p, float2(uSplit.x, -uSplit.y) * 0.35, uBand[2].rgb, a * 0.55), col);
    col = over(ridge(p, float2(-uSplit.x, uSplit.y), uBand[3].rgb, a), col);
    col = over(ridge(p, float2(0.0), uBand[0].rgb, a * 0.9), col);
  }

  if (uWash.z > 0.002) {
    float d = ellipse(p - c, uWash.xy);
    float w = d < 0.36 ? 1.0 : d < 0.6 ? mix(1.0, 0.83, (d - 0.36) / 0.24) : d < 0.832 ? mix(0.83, 0.0, (d - 0.6) / 0.232) : 0.0;
    w *= softStep((p.y - bandY(p.x)) * 0.17) * uWash.z;
    col = over(float4(w), col);
  }

  // A loud voice reaches past the canvas: end it softly.
  return half4(col * smoothstep(0.0, 0.35, p.y / uSize.y));
}
`;
