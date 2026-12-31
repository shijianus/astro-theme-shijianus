import { ChevronRight, ShieldCheck } from 'lucide-react';
import { siBlender, siJavascript, siPython, siThreedotjs } from 'simple-icons';
import type { StudioTool } from '../../data/lab-studio';

export type StudioStarter = StudioTool | 'JavaScript';
const logos = { Blender: siBlender, 'Three.js': siThreedotjs, Python: siPython, JavaScript: siJavascript };
export function ToolLogo({ name, size = 18 }: { name: StudioStarter; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={logos[name].path} /></svg>;
}

const starters: [StudioStarter, string][] = [
  ['Blender', '导入 GLB 模型'], ['Three.js', '调节几何与材质'], ['Python', '生成场景 JSON'], ['JavaScript', '编写交互示例'],
];
export function StudioToolchain({ onSelect }: { onSelect: (tool: StudioStarter) => void }) {
  return <section className="studio-start" aria-labelledby="studio-start-title">
    <header><h2 id="studio-start-title">创作沙盒</h2><span><ShieldCheck size={14} />先预览，后发布</span></header>
    <div className="studio-starters">
      {starters.map(([tool, hint]) => <button key={tool} type="button" data-tool={tool} onClick={() => onSelect(tool)}>
        <span className="studio-tool-icon"><ToolLogo name={tool} size={23} /></span>
        <span><b>{tool}</b><small>{hint}</small></span><ChevronRight size={16} aria-hidden="true" />
      </button>)}
    </div>
  </section>;
}
