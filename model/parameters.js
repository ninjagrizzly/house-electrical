houseData("parameters", [
{"id":"floor2","z":3650,"routeHeight":2930},
{"id":"routing","noTransit":"wc","spotRooms":["wc","entry","boiler"],"defaultSpotZ":3215,"upperSpotHeight":2890,"stackMinZ":2690,"ceilingLayerZ":3000,"upperLiftRange":[2800,3000],"fanNode":"U_R","fanAxis":0,"fanSide":1,"panelWidth":800,"reason":"На магистрали гардероба полосы идут в одну сторону, чтобы не пересекать вертикали соседних стопок у стояка."},
{"id":"sizing","fixed":true,"openSlab":"boiler","smallLoad":["QF4","QF7","QF22","QF26","QF5","M"],"fixedLoad":["QF22","QF5"],"separate":["QFD3"],"reason":"Малая нагрузка не входит в число нагруженных цепей. Приводы штор, ворота и домофон стационарны. Варочная проходит отдельно, в собственной гильзе и гофре."},
{"id":"underlay","x0":-2279.4,"y0":-691,"w":11324,"h":10601},
{"id":"unrouted","text":"QF6 важные розетки (не назначены), QF8 охрана, QF16–QF19 улица и полив, QF9 баня 5×6, QFD1 зарядка авто 5×4, QFD2 электрокотёл 5×2,5, генератор 3×6"}
]);
