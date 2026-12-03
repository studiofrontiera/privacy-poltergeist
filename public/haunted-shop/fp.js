// DEMO: a typical browser-fingerprinting routine (canvas + WebGL). Values are computed and discarded.
(function(){try{var c=document.createElement('canvas');c.width=220;c.height=40;var x=c.getContext('2d');x.textBaseline='top';x.font='16px Arial';x.fillStyle='#f60';x.fillRect(0,0,100,20);x.fillStyle='#069';x.fillText('Hollow Pines \u{1F56F}',2,2);c.toDataURL();
var g=document.createElement('canvas').getContext('webgl');if(g){var d=g.getExtension('WEBGL_debug_renderer_info');if(d){g.getParameter(d.UNMASKED_VENDOR_WEBGL);g.getParameter(d.UNMASKED_RENDERER_WEBGL);}}}catch(e){}})();
