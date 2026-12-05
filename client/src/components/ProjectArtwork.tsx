import { useId } from 'react';

interface Props {
  category?: string | null;
}

export default function ProjectArtwork({ category }: Props) {
  const gridId = `project-grid-${useId().replace(/:/g, '')}`;
  const kind = ['绿色节能', '安全环保'].includes(category || '')
    ? 'energy'
    : ['流程优化', '管理改善', '降本增效', '用户体验'].includes(category || '')
      ? 'flow'
      : category === '技术创新'
        ? 'signal'
        : 'knowledge';

  return (
    <figure className={`project-artwork project-artwork--${kind}`}>
      <svg
        viewBox="0 0 560 340"
        role="img"
        aria-label={`${category || '创新'}分类概念图，非项目实景或实际方案图`}
        preserveAspectRatio="xMidYMid meet"
      >
        <defs>
          <pattern id={gridId} width="28" height="28" patternUnits="userSpaceOnUse">
            <path d="M28 0H0v28" fill="none" stroke="currentColor" strokeWidth="0.6" opacity="0.13" />
          </pattern>
        </defs>
        <rect width="560" height="340" className="project-artwork-paper" />
        <rect width="560" height="340" fill={`url(#${gridId})`} />
        <g fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round">
          {kind === 'energy' && (
            <>
              <path d="m112 220 154-76 190 89-158 76Z" className="project-artwork-tint" stroke="none" opacity="0.5" />
              <path d="m135 117 131-65 159 77-132 66Z" className="project-artwork-paper" />
              <path d="m135 117 158 78v83l-158-78Z" className="project-artwork-tint" />
              <path d="m293 195 132-66v83l-132 66Z" className="project-artwork-paper" />
              <path d="m155 116 111-55 139 68-111 56Z" className="project-artwork-tint" />
              <path d="m183 102 139 68m-110-82 139 68m-109-83 139 69m-88-68-111 56m140-41-111 56m140-42-111 56" strokeWidth="0.8" />
              <path d="m157 151 24 12v31l-24-12Zm43 21 24 12v31l-24-12Zm43 21 24 12v31l-24-12Z" className="project-artwork-paper" />
              <path d="m316 209 27-14v31l-27 14Zm48-24 27-14v31l-27 14Z" className="project-artwork-tint" />
              <circle cx="429" cy="64" r="25" className="project-artwork-paper" />
              <path d="m432 48-15 20h13l-5 15 18-22h-14Z" fill="currentColor" stroke="none" />
              <path d="M105 94V73h35m283 184h25v-29M79 239h31m-46 15h46" opacity="0.5" />
            </>
          )}
          {kind === 'flow' && (
            <>
              <path d="M148 164h90m84 0h88M280 124V76h168v48M280 208v45H113v-45" />
              <rect x="71" y="124" width="84" height="84" rx="5" className="project-artwork-paper" />
              <rect x="238" y="124" width="84" height="84" rx="5" className="project-artwork-tint" />
              <rect x="406" y="124" width="84" height="84" rx="5" className="project-artwork-paper" />
              <path d="m191 159 7 5-7 5m167-10 7 5-7 5M89 146h47m-47 17h33m-33 17h47m-47 14h24m153-29 12 12 25-28m130-3h48m-48 17h34m-34 17h48" />
              <circle cx="448" cy="76" r="5" fill="currentColor" />
              <circle cx="113" cy="253" r="5" fill="currentColor" />
              <path d="M71 106h29m138 0h29m139 0h29M71 92h12m155 0h12m156 0h12" opacity="0.5" />
            </>
          )}
          {kind === 'signal' && (
            <>
              <circle cx="280" cy="166" r="106" opacity="0.2" />
              <circle cx="280" cy="166" r="80" opacity="0.4" />
              <circle cx="280" cy="166" r="51" className="project-artwork-tint" />
              <path d="M63 166h112l19-38 23 71 26-105 29 147 24-94 20 37 16-18h165" strokeWidth="2" />
              <path d="M280 42v19m0 211v19M155 166h-20m290 0h-20" opacity="0.6" />
              <circle cx="280" cy="166" r="5" fill="currentColor" />
              <path d="M78 77h43m-43 14h25m318 159h43m-25 14h25" opacity="0.5" />
            </>
          )}
          {kind === 'knowledge' && (
            <>
              <path d="m138 121 133-63 153 73-134 66Z" className="project-artwork-paper" />
              <path d="m138 121 152 76v64l-152-72Z" className="project-artwork-tint" />
              <path d="m290 197 134-66v64l-134 66Z" className="project-artwork-paper" />
              <path d="m138 143 152 76 134-66m-286 12 152 76 134-66" />
              <path d="m193 117 78-37 94 45-78 38Z" className="project-artwork-tint" />
              <path d="m223 112 64 31m-36-44 64 31M110 227H78m32 15H59" />
              <circle cx="430" cy="67" r="24" className="project-artwork-paper" />
              <path d="M419 67h22m-11-11v22M169 66h-38v25m303 159h25v-25" opacity="0.65" />
            </>
          )}
          <path d="M24 42V24h18M518 24h18v18M24 285v18h18M518 303h18v-18" opacity="0.35" />
        </g>
      </svg>
      <figcaption>分类概念图 · 非实景</figcaption>
    </figure>
  );
}
