import type { LabScenePayload } from '../lib/lab-studio-data';
import type { LabLanguage } from '../lib/lab-schema';

export type StudioTool = 'Blender' | 'Three.js' | 'Python';
export interface StudioExhibit {
  id: string;
  title: string;
  author: string;
  description: string;
  medium: StudioTool;
  format: string;
  cover: string;
  landscape?: string;
  alt: string;
  theme: 'rover' | 'knot' | 'terrain';
  asset: { kind: 'model'; url: string } | { kind: 'scene'; scene: LabScenePayload };
  source?: { url: string; label: string };
}

export interface StudioExperiment {
  id: string;
  title: string;
  description: string;
  author: string;
  category: string;
  tags: string[];
  language: LabLanguage;
  createdAt: string;
}

const directory = '/lab/studio';
export const studioExhibits: StudioExhibit[] = [
  {
    id: 'lunar-rover', title: '月面勘探车', author: 'shijianus', medium: 'Blender', format: 'GLB', theme: 'rover',
    description: '在月球山脊下，近距离观察这辆六轮探测车的悬挂结构、观测桅杆和太阳能板。',
    cover: `${directory}/rover.webp`, landscape: `${directory}/moon-landscape.webp`, alt: '橙白色六轮月面勘探车，带观测桅杆与蓝色太阳能板',
    asset: { kind: 'model', url: `${directory}/rover.glb` },
    source: { url: `${directory}/rover.py`, label: 'Blender 建模脚本' },
  },
  {
    id: 'trefoil-knot', title: '三叶环结', author: 'shijianus', medium: 'Three.js', format: '参数几何', theme: 'knot',
    description: '一根连续的管线绕成三叶结。改变管径和绕转参数，观察投影里的交叉点。',
    cover: `${directory}/knot.webp`, alt: '薄荷青色的立体三叶环结',
    asset: { kind: 'scene', scene: { shape: 'knot', color: '#62d9b2', amplitude: 1, frequency: 1 } },
  },
  {
    id: 'tidal-surface', title: '潮汐曲面', author: 'shijianus', medium: 'Python', format: '参数曲面', theme: 'terrain',
    description: '让两组周期波在网格上交叠。调整振幅和频率，或用 Python 生成自己的场景文件。',
    cover: `${directory}/terrain.webp`, alt: '紫色方形网格上起伏交叠的波形曲面',
    asset: { kind: 'scene', scene: { shape: 'wave', color: '#b69af5', amplitude: 0.9, frequency: 1.35 } },
    source: { url: `${directory}/terrain.py`, label: 'Python 源文件' },
  },
];
