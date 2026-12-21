export const budgets=[144000,230400,320000,405000,580000,921600]

// Time the work done by the frame callback, excluding time waiting for vsync.
export class Quality {
  constructor(touch=false) {
    this.tier=touch?0:1
    this.limit(touch)
  }
  limit(touch,nativePixels=Infinity) {
    this.max=touch?2:budgets.length-1
    while(this.max>0&&budgets[this.max-1]>=nativePixels) this.max--
    this.tier=Math.min(this.tier,this.max)
    this.frames=this.total=this.fast=this.slow=0
  }
  record(ms,nativePixels,interval=0) {
    // Also account for presentation stalls outside the measured work.
    // A steady 30 Hz display alone should not force the lowest tier.
    if(interval>38) this.slow++
    this.total+=ms
    if(++this.frames<8&&ms<=50) return
    const mean=this.total/this.frames
    const stuttering=this.slow>=4
    this.frames=this.total=this.slow=0
    if(ms>50||mean>16.7||stuttering) {
      this.tier=Math.max(0,this.tier-(ms>50||mean>33?2:1))
      this.fast=0
    } else if(mean<11.5&&budgets[this.tier]<nativePixels&&this.tier<this.max) {
      if(++this.fast===15) {
        this.tier++
        this.fast=0
      }
    } else this.fast=0
  }
}
