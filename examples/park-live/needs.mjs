// Integers in [0,100]. Rates are points per simulated second.
export function initNeeds(n,index){
  n.budget=n.preferredBudget=index%4===3?'8':'15'
  n.rates={food:2+index%3,drink:3+index%2,fun:2+(index+1)%3}
  n.needs={food:'32',drink:'40',fun:'36',[n.kind]:'72'}
  if(index%6===0){n.needs.drink='65';n.rates.drink=6}
  n.changes=0
}

export function growNeeds(n){
  for(const key of Object.keys(n.rates)){
    n.needs[key]=String(Math.min(100,Number(n.needs[key])+n.rates[key]))
  }
}

// An existing plan gets up to eight points of preference to reduce reversals.
export function priorities(n){
  const values={}
  for(const [key,value] of Object.entries(n.needs)){
    const level=Number(value)
    const penalty=n.previous&&key!==n.kind?8:0
    values[key]=String(level<35?0:level-penalty)
  }
  return values
}
