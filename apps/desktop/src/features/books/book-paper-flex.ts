const svgNamespace = 'http://www.w3.org/2000/svg';
/** One continuous silhouette and one small edge arc; the paper is never split into strips. */
export function createBookPaperFlex(layer: HTMLElement, front: HTMLElement, back: HTMLElement,
  width: number, height: number, forward: boolean) {
  const frontPage = front.firstElementChild as HTMLElement;
  const backPage = back.firstElementChild as HTMLElement;
  front.classList.add('book-turn-flex-face');
  back.classList.add('book-turn-flex-face');
  frontPage.style.transformOrigin = '0 50%';
  backPage.style.transformOrigin = '100% 50%';
  const rim = document.createElementNS(svgNamespace, 'svg');
  rim.classList.add('book-turn-paper-rim');
  rim.setAttribute('aria-hidden', 'true');
  const outline = document.createElementNS(svgNamespace, 'svg');
  outline.classList.add('book-turn-paper-shadow');
  outline.setAttribute('aria-hidden', 'true');
  outline.style.width = `${width}px`;
  outline.style.height = `${height}px`;
  const penumbra = document.createElementNS(svgNamespace, 'path');
  penumbra.setAttribute('fill', 'none');
  penumbra.setAttribute('stroke', '#0000000f');
  penumbra.setAttribute('stroke-width', '7');
  const contact = document.createElementNS(svgNamespace, 'path');
  contact.setAttribute('fill', 'none');
  contact.setAttribute('stroke', '#0000002b');
  contact.setAttribute('stroke-width', '2');
  const edge = document.createElementNS(svgNamespace, 'path');
  edge.setAttribute('fill', 'currentColor');
  edge.setAttribute('stroke', '#00000028');
  edge.setAttribute('stroke-width', '.6');
  const glint = document.createElementNS(svgNamespace, 'path');
  glint.setAttribute('fill', 'none');
  glint.setAttribute('stroke', '#ffffff55');
  glint.setAttribute('stroke-width', '.6');
  outline.append(penumbra, contact);
  front.parentElement!.insertBefore(outline, front);
  rim.append(edge, glint);
  layer.append(rim);

  return (progress: number, hinge: number, y: number, airborne: number) => {
    const bend = Math.sin(progress * Math.PI);
    const compression = 1 - bend * .01;
    const paperWidth = width * compression;
    const angle = (forward ? -1 : 1) * bend * (.55 + .55 * (1 - progress));
    const slope = Math.tan(angle * Math.PI / 180);
    const arch = height * .035 * bend;
    const upperCorner = width * .055 * bend;
    const lowerCorner = width * .02 * bend;
    const upperX = paperWidth - upperCorner;
    const lowerX = paperWidth - lowerCorner;
    const top = slope * upperX + upperCorner * .65;
    const bottom = height + slope * lowerX - lowerCorner * .3;
    function silhouette(mirrored: boolean) {
      const x = (value: number) => mirrored ? width - value : value;
      return `path("M ${x(0)} 0 C ${x(paperWidth * .28)} ${slope * paperWidth * .28 + arch * .3}, ${x(paperWidth * .72)} ${slope * paperWidth * .72 + arch}, ${x(upperX)} ${top} C ${x(paperWidth)} ${top + height * .18}, ${x(paperWidth)} ${bottom - height * .18}, ${x(lowerX)} ${bottom} C ${x(paperWidth * .72)} ${height + slope * paperWidth * .72 - arch * .45}, ${x(paperWidth * .28)} ${height + slope * paperWidth * .28 - arch * .2}, ${x(0)} ${height} Z")`;
    }
    front.style.clipPath = silhouette(false);
    back.style.clipPath = silhouette(true);
    frontPage.style.transform = `skewY(${angle}deg) scaleX(${compression})`;
    backPage.style.transform = `skewY(${-angle}deg) scaleX(${compression})`;

    // At the edge-on instant, a bowed strip remains visible rather than a vanishing flat plane.
    const arcWidth = width * .028 * bend ** 3;
    const spine = forward ? arcWidth : 0;
    const free = forward ? 0 : arcWidth;
    const inner = spine + (free - spine) * .32;
    rim.style.left = `${hinge - (forward ? arcWidth : 0)}px`;
    rim.style.top = `${y}px`;
    rim.style.width = `${arcWidth}px`;
    rim.style.height = `${height}px`;
    edge.style.opacity = glint.style.opacity = String(bend ** 8 * .86);
    const frontFacing = forward ? progress < .5 : progress >= .5;
    rim.style.color = (frontFacing ? frontPage : backPage).style.backgroundColor;
    edge.setAttribute('d', `M ${spine} 0 C ${spine} ${height * .18}, ${free} ${height * .28}, ${free} ${height * .5} C ${free} ${height * .72}, ${spine} ${height * .82}, ${spine} ${height} C ${inner} ${height * .72}, ${inner} ${height * .28}, ${spine} 0 Z`);
    glint.setAttribute('d', `M ${spine} 0 C ${spine} ${height * .18}, ${free} ${height * .28}, ${free} ${height * .5} C ${free} ${height * .72}, ${spine} ${height * .82}, ${spine} ${height}`);
    // The edge lives in the sheet's own plane, so CSS applies exactly the same perspective.
    const edgePath = `M ${upperX} ${top} C ${paperWidth} ${top + height * .18}, ${paperWidth} ${bottom - height * .18}, ${lowerX} ${bottom}`;
    penumbra.setAttribute('d', edgePath);
    contact.setAttribute('d', edgePath);
    penumbra.style.opacity = contact.style.opacity = String(bend * airborne);
    layer.style.setProperty('--turn-crest', `${30 + bend * 42}%`);
  };
}
