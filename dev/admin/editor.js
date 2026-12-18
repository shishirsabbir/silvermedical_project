const workspace = document.querySelector('#workspace');
const review = document.querySelector('#review');
const rail = document.body.dataset.layout === 'rail';
const source = new Image();
source.src = '../../apps/storefront/public/images/catalogue/stethoscope.webp';
const paths = {
  crop: 'M6 3v15h15M3 6h15v15',
  rotate: 'M4 9a8 8 0 1 1 0 7M4 4v5h5',
  resize: 'M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6M4 4l5 5m11 11-5-5',
  layers: 'm3 8 9-5 9 5-9 5zM3 12l9 5 9-5M3 16l9 5 9-5',
  undo: 'm8 4-5 5 5 5M4 9h9a6 6 0 0 1 0 12',
  redo: 'm16 4 5 5-5 5m4-5h-9a6 6 0 0 0 0 12',
  back: 'm10 5-7 7 7 7M3 12h18', done: 'm4 12 5 5L20 6',
  image: 'M3 4h18v16H3zM4 18l5-6 4 3 3-5 5 6M7 8h1',
  minus: 'M5 12h14', plus: 'M5 12h14M12 5v14',
  fit: 'M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6',
  swap: 'M4 12h16m-6-6 6 6-6 6'
};
const names = {crop:'Crop', rotate:'Rotate', resize:'Resize', layers:'Layers'};
const tools = rail ? ['crop','rotate','resize','layers'] : ['crop','rotate','resize'];
const $ = (selector) => workspace.querySelector(selector);
const icon = (name) => '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="' + paths[name] + '"/></svg>';
const button = (action, label, symbol, className = '', compact = false) =>
  '<button data-action="' + action + '" class="' + className + '" aria-label="' + label + '" title="' + label + '">' +
  (symbol ? icon(symbol) : '') + (compact ? '' : label) + '</button>';
const dim = (image) => image.width + ' × ' + image.height + ' px';
const clamp = (value, min, max) => Math.max(min, Math.min(value, max));
function canvas(width, height) {
  const result = document.createElement('canvas');
  result.width = width;
  result.height = height;
  return result;
}
function paint(target, image) {
  target.width = image.width;
  target.height = image.height;
  target.getContext('2d').drawImage(image, 0, 0);
}
let committed, versions, step, tool, zoom, crop, angle, outputWidth, opacity;
let stageObserver, drag;
const current = () => versions[step];
const announce = (message) => { document.querySelector('#announcement').textContent = message; };

function openEditor() {
  if (review.open) review.close();
  versions = [committed];
  step = 0;
  zoom = 1;
  const panel = '<section class="panel" aria-label="Tool settings"><div class="panel-head"></div><div class="controls"></div></section>';
  workspace.innerHTML = '<div class="studio ' + (rail ? 'rail-layout' : '') + '">' +
    '<header class="mast"><div class="identity"><img alt="" src="../../apps/storefront/public/brand/silver-medical-mark.svg"><span>WorkSpace</span></div>' +
    '<div class="doc"><h1>Image editor</h1><span>stethoscope.webp</span></div><div class="actions">' +
    button('review','Review','back') + button('done','Done','done','finish') + '</div></header>' +
    '<div class="bar"><nav class="tools" aria-label="Editing tools">' + tools.map(key => button(key,names[key],key,'tool')).join('') +
    '</nav><div class="history">' + button('undo','Undo','undo','',true) + button('redo','Redo','redo','',true) + '</div></div>' +
    '<section class="work" aria-label="Image canvas"><div class="stage"><div class="surface"><div class="frame"><canvas aria-label="Stethoscope preview"></canvas>' +
    '<div class="crop-box" tabindex="0" role="group" aria-label="Crop selection. Drag or use arrow keys to move."><i data-corner="nw"></i><i data-corner="ne"></i><i data-corner="sw"></i><i data-corner="se"></i></div></div></div></div>' +
    (rail ? '</section>' + panel : panel + '</section>') +
    '<footer class="foot"><div class="group">' + icon('image') + '<span class="measure"></span></div><div class="zoom">' +
    button('out','Zoom out','minus','',true) + '<output class="readout"></output>' + button('in','Zoom in','plus','',true) +
    button('fit','Fit',null) + '</div><a class="swap" href="' + (rail ? 'index.html">Canvas-first' : 'tool-rail.html">Tool rail') + icon('swap') + '</a></footer></div>';
  stageObserver = new ResizeObserver(fitFrame);
  stageObserver.observe($('.stage'));
  selectTool(rail ? 'crop' : null);
  $('[data-action="' + (rail ? 'crop' : 'review') + '"]').focus({preventScroll:true});
}
function selectTool(next) {
  tool = next;
  angle = 0;
  opacity = 100;
  outputWidth = current().width;
  crop = {ratio: 'original', size: 100, x: 0, y: 0};
  resetCrop();
  $('.tools').querySelectorAll('button').forEach(item => item.setAttribute('aria-pressed', String(item.dataset.action === tool)));
  $('.panel').hidden = !tool;
  if (tool) {
    $('.panel-head').innerHTML = icon(tool) + '<h2>' + names[tool] + '</h2>';
    const controls = {
      crop: '<label>Aspect ratio<select id="ratio"><option value="original">Original</option><option value="1">Square · 1:1</option><option value="0.8">Portrait · 4:5</option><option value="1.5">Landscape · 3:2</option></select></label>' +
        '<label>Crop size<input type="range" id="size" min="20" max="100" value="100"></label><output id="selection" class="readout"></output>',
      rotate: button('left','90° left',null,'outlined') + button('right','90° right',null,'outlined') + '<output id="rotation" class="readout"></output>',
      resize: '<label>Width in pixels<input id="width" type="number" required min="1" max="2048" value="' + outputWidth + '"></label><output id="height" class="readout"></output>',
      layers: '<strong>Original image</strong><label>Opacity<input id="opacity" type="range" min="0" max="100" value="100"></label><output id="alpha" class="readout"></output>'
    };
    $('.controls').innerHTML = controls[tool] + button('apply','Apply ' + (tool === 'layers' ? 'opacity' : names[tool].toLowerCase()),'done','primary');
  }
  draw();
}
function resetCrop() {
  const image = current();
  const ratio = crop.ratio === 'original' ? image.width / image.height : Number(crop.ratio);
  const width = Math.min(image.width, image.height * ratio) * crop.size / 100;
  crop.w = Math.max(1, Math.round(width));
  crop.h = Math.max(1, Math.round(width / ratio));
  crop.x = Math.floor((image.width - crop.w) / 2);
  crop.y = Math.floor((image.height - crop.h) / 2);
}
function updateCrop() {
  const image = current();
  const box = $('.crop-box');
  Object.assign(box.style, {left: crop.x/image.width*100 + '%', top: crop.y/image.height*100 + '%',
    width: crop.w/image.width*100 + '%', height: crop.h/image.height*100 + '%'});
  $('#selection').textContent = crop.w + ' × ' + crop.h + ' px';
}
function renderEdit(finaliseCrop) {
  const image = current();
  if (tool === 'crop' && finaliseCrop) {
    if (crop.w === image.width && crop.h === image.height) return image;
    const result = canvas(crop.w, crop.h);
    result.getContext('2d').drawImage(image, crop.x, crop.y, crop.w, crop.h, 0, 0, crop.w, crop.h);
    return result;
  }
  if (tool === 'rotate' && angle) {
    const swap = angle % 180 !== 0;
    const result = canvas(swap ? image.height : image.width, swap ? image.width : image.height);
    const ctx = result.getContext('2d');
    ctx.translate(result.width/2, result.height/2);
    ctx.rotate(angle * Math.PI/180);
    ctx.drawImage(image, -image.width/2, -image.height/2);
    return result;
  }
  if (tool === 'resize' && outputWidth !== image.width) {
    const result = canvas(outputWidth, Math.max(1, Math.round(outputWidth * image.height / image.width)));
    result.getContext('2d').drawImage(image, 0, 0, result.width, result.height);
    return result;
  }
  if (tool === 'layers' && opacity !== 100) {
    const result = canvas(image.width, image.height);
    const ctx = result.getContext('2d');
    ctx.globalAlpha = opacity / 100;
    ctx.drawImage(image, 0, 0);
    return result;
  }
  return image;
}
function fitFrame() {
  const stage = $('.stage');
  if (!stage) return;
  const preview = $('.frame canvas');
  const fit = Math.max(.01, Math.min((stage.clientWidth-48)/preview.width, (stage.clientHeight-48)/preview.height));
  const scale = fit * zoom;
  $('.frame').style.width = Math.round(preview.width*scale) + 'px';
  $('.frame').style.height = Math.round(preview.height*scale) + 'px';
  $('.zoom output').textContent = Math.round(scale * 100) + '%';
  $('[data-action=in]').disabled = zoom >= 3;
  $('[data-action=out]').disabled = zoom <= .5;
}
function draw() {
  const preview = renderEdit(false);
  paint($('.frame canvas'), preview);
  $('.measure').textContent = dim(preview);
  $('.crop-box').hidden = tool !== 'crop';
  if (tool === 'crop') updateCrop();
  if (tool === 'rotate') $('#rotation').textContent = angle + '°';
  if (tool === 'resize') $('#height').textContent = 'Height ' + preview.height + ' px';
  if (tool === 'layers') $('#alpha').textContent = opacity + '%';
  $('[data-action=undo]').disabled = step === 0;
  $('[data-action=redo]').disabled = step === versions.length-1;
  fitFrame();
}
function commitTool() {
  const edited = renderEdit(true);
  if (edited !== current()) {
    versions.splice(step + 1);
    versions.push(edited);
    step++;
  }
}
function showReview() {
  stageObserver?.disconnect();
  workspace.innerHTML = '<section class="gallery"><h1>Product gallery</h1><canvas class="gallery-thumb" aria-label="Gallery image"></canvas>' +
    button('open-review','Review image','image','primary') + '</section>';
  paint($('.gallery-thumb'), committed);
  paint(review.querySelector('canvas'), committed);
  document.querySelector('#review-size').textContent = dim(committed);
  review.showModal();
  review.querySelector('[data-action=edit]').focus();
}
workspace.addEventListener('click', event => {
  const action = event.target.closest('button')?.dataset.action;
  if (!action) return;
  if (tools.includes(action)) {
    if (action === tool) return;
    if (tool === 'resize' && !$('#width').reportValidity()) return;
    commitTool();
    return selectTool(action);
  }
  switch (action) {
    case 'done':
      if (tool === 'resize' && !$('#width').reportValidity()) return;
      commitTool();
      committed = current();
      return showReview();
    case 'review': return showReview();
    case 'open-review': return review.showModal();
    case 'apply':
      if (tool === 'resize' && !$('#width').reportValidity()) return;
      commitTool();
      announce(names[tool] + ' applied. ' + dim(current()));
      return selectTool(rail ? tool : null);
    case 'left': angle = (angle - 90) % 360; break;
    case 'right': angle = (angle + 90) % 360; break;
    case 'undo': step--; return selectTool(rail ? tool : null);
    case 'redo': step++; return selectTool(rail ? tool : null);
    case 'out': zoom = Math.max(.5, zoom - .25); return fitFrame();
    case 'in': zoom = Math.min(3, zoom + .25); return fitFrame();
    case 'fit': zoom = 1; return fitFrame();
  }
  draw();
});
workspace.addEventListener('input', ({target}) => {
  switch (target.id) {
    case 'ratio': crop.ratio = target.value; resetCrop(); break;
    case 'size': crop.size = Number(target.value); resetCrop(); break;
    case 'width':
      if (!target.validity.valid) return;
      outputWidth = target.valueAsNumber; break;
    case 'opacity': opacity = Number(target.value); break;
    default: return;
  }
  draw();
});
function moveCrop(x, y) {
  crop.x = clamp(Math.round(x), 0, current().width-crop.w);
  crop.y = clamp(Math.round(y), 0, current().height-crop.h);
  updateCrop();
}
workspace.addEventListener('pointerdown', event => {
  const box = event.target.closest('.crop-box');
  if (!box) return;
  drag = {px:event.clientX, py:event.clientY, x:crop.x, y:crop.y,
    w:crop.w, h:crop.h, size:crop.size, corner:event.target.dataset.corner};
  box.setPointerCapture(event.pointerId);
});
workspace.addEventListener('pointermove', event => {
  if (!drag) return;
  const rect = $('.frame').getBoundingClientRect();
  const dx = (event.clientX-drag.px)*current().width/rect.width;
  const dy = (event.clientY-drag.py)*current().height/rect.height;
  if (!drag.corner) return moveCrop(drag.x+dx, drag.y+dy);
  const west = drag.corner.endsWith('w');
  const north = drag.corner.startsWith('n');
  const change = Math.abs(dx/drag.w) > Math.abs(dy/drag.h)
    ? (west ? -dx : dx)/drag.w : (north ? -dy : dy)/drag.h;
  const maxScale = Math.min((west ? drag.x+drag.w : current().width-drag.x)/drag.w,
    (north ? drag.y+drag.h : current().height-drag.y)/drag.h);
  const scale = clamp(1+change, 20/drag.size, maxScale);
  crop.w = Math.max(1, Math.round(drag.w*scale));
  crop.h = Math.max(1, Math.round(drag.h*scale));
  crop.size = clamp(Math.round(drag.size*scale), 20, 100);
  $('#size').value = crop.size;
  moveCrop(west ? drag.x+drag.w-crop.w : drag.x, north ? drag.y+drag.h-crop.h : drag.y);
});
workspace.addEventListener('lostpointercapture', () => { drag = null; });
document.addEventListener('keydown', event => {
  if (!workspace.querySelector('.studio')) return;
  if (event.key === 'Escape') { event.preventDefault(); showReview(); return; }
  const direction = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key];
  if (direction && event.target.matches('.crop-box')) {
    event.preventDefault();
    const increment = event.shiftKey ? 10 : 1;
    moveCrop(crop.x+direction[0]*increment, crop.y+direction[1]*increment);
  }
});
review.querySelector('[data-action=edit]').addEventListener('click', openEditor);
review.querySelector('.close').addEventListener('click', () => review.close());
review.addEventListener('close', () => $('[data-action=open-review]')?.focus());
source.decode().then(() => {
  committed = canvas(source.naturalWidth, source.naturalHeight);
  committed.getContext('2d').drawImage(source, 0, 0);
  openEditor();
}).catch(() => { workspace.textContent = 'The sample photo could not be opened. Open this mockup from its folder in the Silver Medical repository.'; });
