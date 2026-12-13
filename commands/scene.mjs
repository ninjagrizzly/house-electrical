// Страница для обсуждения. Сохраняем текущие исходники и данные альтернатив
// в одном локальном HTML, чтобы любое сравнение можно было повторить.
import {readFileSync,existsSync,mkdirSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {loadModel,readModel,ROOT} from '../tools/model.mjs';
import {preview} from './edit.mjs';
import {planFrom,jsonFile} from './edit-cli.mjs';
import {buildDependencyIndex} from './dependencies.mjs';
import {query} from './context.mjs';

function describe(model,ids) {
  const index = buildDependencyIndex(model);
  const selection = ids.flatMap(id => {
    try { return [index.find(id).ref]; }
    catch { return []; } // Точка может отсутствовать только в одном варианте.
  });
  const problems=query(model,'conflicts').rows.flatMap(r=>[
    ...(r.box?['items:'+r.box]:[]),...r.cables.map(id=>'cables:'+id),
  ]);
  return {selection,problems:[...new Set(problems)]};
}

export function scene(ids,options={}) {
  const before=loadModel(), input=options.plan && jsonFile(options.plan);
  const plans = !input ? [] : input.variants && !options.pick ?
    input.variants.map(v=>v.plan) : [planFrom(input,options.pick)];
  const config = options.config ? jsonFile(options.config) : {};
  const variants = [{name:'Исходная',...describe(before,ids),changed:[]}];
  for (const plan of plans) {
    const {after,report}=preview(before,plan);
    const {diff}=report;
    const changed=[...new Set([...diff.direct,...diff.indirect].map(r=>r.key+':'+r.id))];
    variants[0].changed.push(...changed);
    variants.push({name:'Вариант '+variants.length,data:after.data,ok:report.ok,changed,
      lengthMm:diff.lengthMm.delta,buyM:diff.buyM.delta,errors:report.validation.errors.map(e=>e.name),...describe(after,ids)});
  }
  variants[0].changed=[...new Set(variants[0].changed)];
  if (ids.length && !variants.some(v=>v.selection.length===ids.length)) throw new Error('Проверьте ID выбора '+ids.join(', '));
  const data=JSON.stringify({...config,variants}).replaceAll('<','\\u003c');
  const marker='window.HOUSE_MODEL=';
  let page=readModel();
  if (page.split(marker).length!==2) throw new Error('Не найден вход расчёта на страницу');
  page=page.replace(marker,()=> 'window.HOUSE_SCENE='+data+';\n'+marker)
    .replace('window.HouseEngine.calculate(window.houseCollections)',
      "window.HouseEngine.calculate(window.HOUSE_SCENE.variants[Number(new URLSearchParams(location.search).get('variant'))]?.data ?? window.houseCollections)");
  const three=join(ROOT,'node_modules/three/build/three.min.js');
  if (existsSync(three)) page=page.replace(/<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/three@[^"]+"><\/script>/,
    ()=>'<script>\n'+readFileSync(three,'utf8')+'\n</script>');
  const path=resolve(options.out ?? 'snapshots/scene.html');
  if (!/\.html$/i.test(path)) throw new Error('Нужен локальный файл .html');
  mkdirSync(dirname(path),{recursive:true});
  writeFileSync(path,page,{flag:'wx'});
  return {path,variants:variants.length-1};
}
