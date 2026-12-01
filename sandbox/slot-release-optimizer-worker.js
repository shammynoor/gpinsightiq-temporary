'use strict';
self.window=self;
importScripts('../vendor/highs.js?v=1.16.0','../session-builder-mip.js?v=2','slot-release-priorities.js?v=2','slot-release-optimizer.js?v=11');
self.onmessage=async event=>{
 try{const highs=await Module({locateFile:file=>new URL('../vendor/'+file,self.location.href).href});self.SessionBuilderMip.initialize(highs);self.postMessage({result:self.SlotReleaseOptimizer.solve(event.data.data,event.data.options,self.SessionBuilderMip)});}
 catch(error){self.postMessage({error:error?.message||'Optimisation could not be completed.'});}
};
