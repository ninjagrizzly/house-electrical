// Общая точка входа Node и страницы с диска. Этапы получают один результат
// расчёта, а исходные коллекции остаются пригодны для следующего варианта.
(function(){
'use strict';

const node=typeof module!=='undefined' && module.exports;
const stages=node ? {
  ...require('./data.js'), ...require('./routing.js'), ...require('./sizing.js'),
  ...require('./summary.js'), ...require('./montage.js'),
} : null;

function calculate(data,{validate=true}={}){
  const {prepareData,route,size,summarize,buildMontage}=stages || {...window.HouseDataApi,...window.HouseEngine};
  // validate:false используют только тесты намеренно повреждённых моделей в памяти.
  const {collections,...prepared}=prepareData(data,{validate});
  const model={data:collections,...prepared,warns:[],buildMontage};
  Object.assign(model,route(model));
  Object.assign(model,size(model));
  Object.assign(model,summarize(model));
  return model;
}

if(node)module.exports={calculate};
else (window.HouseEngine??={}).calculate=calculate;
})();
