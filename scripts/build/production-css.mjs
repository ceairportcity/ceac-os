import postcss from 'postcss';
import {minify} from 'csso';
import {Features, transform} from 'lightningcss';

// CSSO 5 silently discards modern media-range rules. Fail the build if the
// supported single-pass input contract changes, rather than shipping no phone CSS.
export function minifyProductionCss(source, filename = 'production.css') {
  if (/@media[^{}]*[<>]/i.test(source))
    throw new Error('Unsupported media-range input to CSSO: keep Vite cssMinify disabled so responsive rules survive.');
  // The physical-phone stylesheet correction reads min-/max-width queries in the CSSOM.
  return transform({
    filename,
    code: Buffer.from(minify(source).css),
    minify: true,
    include: Features.MediaRangeSyntax,
  }).code.toString();
}

// Inline only invariant scale values in compiled styles. Keep the declarations
// themselves for inline React styles. Any scoped or second definition opts out.
export function compactScale(assets) {
  const roots = assets.map(asset => postcss.parse(String(asset.source)));
  const values = new Map();
  for (const root of roots) {
    root.walkDecls(/^--ev2-(space|radius|type)-/, decl => {
      const fixed = decl.parent.selector === ':root' && decl.parent.parent === root &&
        /^[.0-9]+(?:px|rem)$/.test(decl.value) && !values.has(decl.prop);
      values.set(decl.prop, fixed ? decl.value : null);
    });
  }
  roots.forEach((root, index) => {
    root.walkDecls(decl => {
      if (decl.prop.startsWith('--') || !decl.value.includes('var(--ev2-') || /["']/.test(decl.value)) return;
      decl.value = decl.value.replace(/var\((--ev2-(?:space|radius|type)-[\w-]+)\)/g,
        (ref, name) => values.get(name) || ref);
    });
    assets[index].source = root.toString();
  });
}
