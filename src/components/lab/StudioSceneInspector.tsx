import { useEffect, useRef, useState } from 'react';
import type { Pane } from 'tweakpane';
import type { LabScenePayload } from '../../lib/lab-studio-data';

const shapes = { 起伏曲面: 'wave', 环形纽结: 'knot' } as const;
const ranges = [
  { key: 'amplitude', label: '振幅', min: 0.1, max: 2, step: 0.1 },
  { key: 'frequency', label: '频率', min: 0.5, max: 4, step: 0.05 },
] as const;

export default function StudioSceneInspector({ scene, onChange, disabled = false }: {
  scene: LabScenePayload;
  onChange: (scene: LabScenePayload) => void;
  disabled?: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const pane = useRef<Pane>(null);
  const model = useRef({ ...scene });
  const latest = useRef({ scene, onChange, disabled });
  latest.current = { scene, onChange, disabled };
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let disposed = false;
    async function mount() {
      const { Pane: Inspector } = await import('tweakpane');
      if (disposed || !host.current) return;
      Object.assign(model.current, latest.current.scene);
      const instance = new Inspector({ container: host.current });
      pane.current = instance;
      instance.addBinding(model.current, 'shape', { label: '形状', options: shapes });
      instance.addBinding(model.current, 'color', { label: '颜色' });
      for (const { key, ...options } of ranges) instance.addBinding(model.current, key, options);
      for (const row of instance.element.querySelectorAll('.tp-lblv')) {
        const label = row.querySelector('.tp-lblv_l')?.textContent?.trim();
        if (!label) continue;
        row.querySelector('input, select')?.setAttribute('aria-label', label);
        if (label === '颜色') row.querySelector('button')?.setAttribute('aria-label', '选取颜色');
      }
      instance.disabled = latest.current.disabled;
      instance.on('change', () => {
        if (!latest.current.disabled) latest.current.onChange({ ...model.current });
      });
      setReady(true);
    }
    void mount().catch(() => {
      pane.current?.dispose();
      pane.current = null;
      // Native controls remain available if the optional panel cannot mount.
    });
    return () => {
      disposed = true;
      pane.current?.dispose();
      pane.current = null;
    };
  }, []);

  useEffect(() => {
    if (!pane.current) return;
    Object.assign(model.current, scene);
    pane.current.refresh();
    pane.current.disabled = disabled;
  }, [scene, disabled]);

  return <>
    <div className="studio-scene-inspector ignore-opencc" data-no-translate="true" ref={host} hidden={!ready} />
    {!ready && <fieldset className="studio-scene-fallback" disabled={disabled}>
      <legend>场景参数</legend>
      <label>形状<select value={scene.shape} onChange={event => onChange({ ...scene, shape: event.target.value === 'knot' ? 'knot' : 'wave' })}>
        {Object.entries(shapes).map(([label, value]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <label>颜色<input type="color" value={scene.color} onChange={event => onChange({ ...scene, color: event.target.value })} /></label>
      {ranges.map(({ key, label, ...bounds }) => <label key={key}>{label} <output>{scene[key]}</output>
        <input type="range" {...bounds} value={scene[key]} onChange={event => onChange({ ...scene, [key]: Number(event.target.value) })} />
      </label>)}
    </fieldset>}
  </>;
}
