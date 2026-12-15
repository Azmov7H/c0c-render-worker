import { writeFile } from 'fs/promises';
const IMAGES = {
  code: 'https://images.unsplash.com/photo-1461749280684-dccba630e2f6?w=1600',
  circuit: 'https://images.unsplash.com/photo-1518770660439-4636190af475?w=1600',
  cyber: 'https://images.unsplash.com/photo-1550751827-4bd374c3f58b?w=1600',
  laptop: 'https://images.unsplash.com/photo-1498050108023-c5249f4df085?w=1600',
};
const SCENE_SEC = 8;
const scene = (n, headline, caption, imageUrl) => ({
  sceneId: `scene-${n}`, sourceSectionId: `scene-${n}`, intent: `QA scene ${n}`,
  durationSec: SCENE_SEC, language: 'ar', direction: 'rtl',
  layers: [
    { id: `bg-${n}`, type: 'background', z: 0, position: { x: 0, y: 0, width: 100, height: 100 },
      style: { background: '#0B0D14' }, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
      entrance: 'fade', exit: 'fade', emphasis: 'none', keyframes: [] },
    { id: `img-${n}`, type: 'image', z: 1, assetRef: '6b1f261e9efd06a0a9cf70e1', assetUrl: imageUrl,
      assetAlt: `scene ${n} photo`, position: { x: 0, y: 0, width: 100, height: 100 },
      transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
      entrance: 'fade', exit: 'fade', emphasis: 'none', keyframes: [] },
    { id: `headline-${n}`, type: 'text', z: 2, text: headline, role: 'headline',
      position: { x: 8, y: 60, width: 84, height: 22 },
      style: { color: '#FFFFFF', fontSize: 72, fontWeight: 800 },
      transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
      entrance: 'fade', exit: 'fade', emphasis: 'none', keyframes: [] },
    { id: `cap-${n}`, type: 'text', z: 3, text: caption, role: 'caption',
      position: { x: 8, y: 84, width: 84, height: 10 },
      style: { color: '#E5E7EB', fontSize: 40, fontWeight: 500 },
      transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
      entrance: 'fade', exit: 'fade', emphasis: 'none', keyframes: [] },
  ],
});
const motion = {
  schemaVersion: 'motion.v1', presetLibraryVersion: 'presets.v1', promptVersion: 'director.v1',
  seed: 'local-qa-arabic', contentLanguage: 'ar', direction: 'rtl',
  scenes: [
    scene(1, 'البرمجة', 'ليه لازم تتعلمها دلوقتي', IMAGES.code),
    scene(2, 'الذكاء الاصطناعي بيغير شغل المبرمجين', 'وده بيحصل أسرع مما تتخيل', IMAGES.circuit),
    scene(3, 'أدوات مجانية تبدأ بيها', 'من غير ما تدفع مليم', IMAGES.cyber),
    scene(4, 'ابدأ دلوقتي', 'أول خطوة أهم من الخطة', IMAGES.laptop),
  ],
  totalDurationSec: 4 * SCENE_SEC, generatedBy: 'fallback',
};
await writeFile('/tmp/comp.json', JSON.stringify({ composition: motion }));
console.log('wrote /tmp/comp.json');
