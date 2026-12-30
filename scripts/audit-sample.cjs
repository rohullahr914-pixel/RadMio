if(process.send)setInterval(()=>{
 const {user,system}=process.cpuUsage()
 if(process.connected)process.send({cpu:user+system,rss:process.memoryUsage.rss()})
},50).unref()
