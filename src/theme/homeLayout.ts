// twoColumn: the caller always renders overview and keypad side by side (the
// web desktop shell), so both columns must fit in `width` at every width.
export function homeLayout(width:number,height:number,multiple:boolean,extraReserved=0,twoColumn=false){
  const wide=twoColumn||width>=880||(width>=640&&height<560);
  const column=Math.floor((width-64)/2);
  const body=Math.min(wide?column:width-32,440);
  const pad=wide?Math.min(column,364):body;
  const compact=!wide&&height<680;
  const gap=wide?(height<370?4:8):(compact?4:7);
  const reserved=wide
    ? 24+4*gap
    : (compact?70:82)+5*gap+(multiple?(compact?318:314):(compact?300:296))+extraReserved;
  const size=Math.max(44,Math.floor(Math.min(72,(pad-24)/4,(height-reserved)/5)));
  return {body,pad,wide,gap,size};
}
