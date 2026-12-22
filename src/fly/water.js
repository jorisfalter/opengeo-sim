import { Material } from 'cesium';

// GlobeFS blends this over its animated normal map and specular highlight.
// Keep the photograph near shore and when looking straight down. At a
// grazing angle most of what reaches the eye is the sky. A closed deck
// also hides the hard reflection of the sun baked into the pass below.
export function waterReflection() {
  return new Material({
    fabric: {
      type: 'SkyReflection',
      uniforms: { cloudShade: 0, diffuseFill: 0, daylight: 1, sunset: 0 },
      source: `
        czm_material czm_getMaterial(czm_materialInput surface) {
          czm_material m = czm_getDefaultMaterial(surface);
          // Diffuse skylight fills the photograph's shadows and softens
          // sunlit patches. Blend around a cool midtone, below the 0.5
          // pivot of imageryLayer.contrast, to keep the overcast dim.
          m.diffuse = vec3(0.23, 0.27, 0.32);
          m.alpha = diffuseFill;
          #ifdef HAS_WATER_MASK
          if (surface.waterMask > 0.0) {
            vec3 eye = normalize(surface.positionToEyeEC);
            float grazing = 1.0 - clamp(dot(eye, surface.normalEC), 0.0, 1.0);
            float reflection = pow(grazing, 4.0);
            vec3 sky = mix(vec3(0.18, 0.39, 0.57), vec3(0.63, 0.76, 0.86), grazing);
            float facing = max(dot(reflect(-eye, surface.normalEC), czm_sunDirectionEC), 0.0);
            sky = mix(sky, vec3(0.98, 0.61, 0.35), sunset * facing * facing);
            sky = mix(sky, vec3(0.46, 0.51, 0.56), cloudShade);
            vec3 deep = vec3(0.055, 0.19, 0.24);
            m.diffuse = mix(deep, sky, 0.12 + 0.85 * reflection) * daylight;
            float veil = 0.32 + 0.30 * reflection + 0.33 * cloudShade;
            m.alpha = smoothstep(0.0, 1.0, surface.waterMask) * mix(0.96, veil, daylight);
          }
          #endif
          return m;
        }
      `,
    },
  });
}
