import {withTools} from './mcp.js'
import {Problem,clean,conflict} from './catalogue.js'
import {invalidate} from './commerce.js'
import {normalize,parse} from './language.js'
const reply=(kind,text,other={})=>({kind,text,...other})
const ask=text=>reply('clarify',text)
const refuse=text=>reply('refuse',text)
const preview=(p,extra=false)=>{
 const list=p.items.map(d=>d.quantity+' × '+d.name).join(', ')
 return reply(extra?'reconfirm':'preview',(extra?'This order is over ₹2,000. Please confirm again. ':'')+list+' from '+p.restaurant_name+' comes to ₹'+p.total+'. Estimated delivery in '+p.eta_minutes+' min to '+p.address+', '+p.city+'. '+(extra?'Confirm ₹'+p.total+'?':'Shall I place this order?'),{cart:p.items,total:p.total,eta:p.eta_minutes,restaurant:p.restaurant_name})
}
const exactYes=/^(yes|yes please|yes confirm|yes place it|yes place the order|haan|han|haan ji|haan kar do|confirm|confirm order|place it|go ahead)$/
function brief(o){return o.status.replaceAll('_',' ').toLowerCase()}
function chooseItem(cart,t){
 const specific=cart.items.find(i=>t.includes(i.id.toLowerCase()))
 if(specific)return specific
 const hits=cart.items.filter(i=>i.name.toLowerCase().split(' (')[0].split(' ').some(w=>new RegExp('\\b'+w+'\\b').test(t.split(/ for | with /)[0])))
 return hits.length===1?hits[0]:cart.items.length===1?cart.items[0]:null
}
export async function chat(u,message,emit){
 const original=structuredClone(u)
 try{
 return await withTools(u,emit,async call=>{
 const text=normalize(message)
 const pending=u.pending
 // A yes only applies to the immediately preceding, still-current preview.
 u.pending=null
 const review=async()=>{
 const p=await call('preview_order')
 u.pending=p.confirmation_id
 return preview(p)
 }
 if(exactYes.test(text)){
 if(!pending||pending!==u.preview?.confirmation_id)return ask('I need to show you a current cart first. Would you like to review it?')
 const o=await call('place_order',{confirmation_id:pending})
 if(!o.placed){u.pending=o.confirmation_id;return preview(o,true)}
 return reply('placed','Order '+o.order_id+' placed with '+o.restaurant_name+' for ₹'+o.total+'. I’ll keep you updated here.',{order:o})
 }
 if(/^(no|no thanks|nope|nahi|stop|never mind|cancel|don.t order|don.t place it)$/.test(text)){
 invalidate(u);return reply('decline','I haven’t placed an order. You can edit your cart or start over.')
 }
 if(/\b(track|where is|status|cancel (?:my |the )?order)\b/.test(text)){
 const cancel=text.includes('cancel')
 const order_id=message.match(/TG-[a-zA-Z0-9_-]{12}/)?.[0]
 const order=await call(cancel?'cancel_order':'track_order',{order_id})
 return reply(cancel?'cancelled':'tracking','Order '+order.order_id+' is '+brief(order)+'.',{order})
 }
 const c=await call('view_cart')
 if(/^(?:please )?(?:(?:show|view|review|place|preview|check|see|show me) )?(?:(?:my|the|this) )?(?:cart|order|checkout|check out|review|preview|order now)(?: please)?$/.test(text)){
 return c.items.length?review():ask('Your cart is empty. What would you like to eat?')
 }
 if(/\b(clear|empty|remove everything|start over)\b/.test(text)){
 for(const d of c.items)await call('add_to_cart',{dish_id:d.id,operation:'remove'})
 return reply('empty','Your cart is empty. We can start fresh.')
 }
 if(/\b(usual|reorder|repeat (?:my |the )?(?:last )?order|same as last time)\b/.test(text)){
 const last=u.orders.find(o=>!o.cancelled)
 if(!last)return ask('There’s no past order to repeat yet. Which dish should I look for?')
 if(c.items.length)return ask('Please clear your cart first. Would you like to keep these items?')
 for(const line of last.items)await call('add_to_cart',{dish_id:line.id,quantity:line.quantity})
 return review()
 }
 const p=parse(message),picked=chooseItem(c,p.t)
 if(p.unknownExclusion)return ask('I can’t verify that restriction from our ingredient labels. Which listed allergen or diet should I filter for?')
 if(/\b(remove|delete|take out)\b/.test(p.t)){
 if(!picked)return ask('Which dish should I remove?')
 const left=await call('add_to_cart',{dish_id:picked.id,operation:'remove'})
 return left.items.length?review():reply('empty','Removed '+picked.name+'. Your cart is empty.')
 }
 const setQty=/\b(make (it|that)|set d\d{4}|change (it|that) to|double (it|that)|quantity)\b/.test(p.t)
 if(setQty){
 if(!picked||!p.qty)return ask(c.items.length?'Which dish and quantity should I change?':'Which dish would you like to order?')
 const n=p.t.includes('double')?picked.quantity*2:p.qty
 if(c.total-picked.subtotal+n*picked.price>(u.context.cap??c.budget))return refuse('That quantity exceeds your ₹'+(u.context.cap??c.budget)+' limit. I left your cart unchanged.')
 await call('add_to_cart',{dish_id:picked.id,quantity:n,operation:'set'})
 return review()
 }
 if(p.swap&&!picked)return ask('Which dish would you like me to swap?')
 const chosen=p.t.match(/^(?:add|choose|order) (d\d{4})\b/)?.[1]?.toUpperCase()
 const offer=u.context.offers?.find(o=>o.id===chosen)
 if(!p.recognized&&!p.swap&&!chosen)return ask('What are you in the mood for, a spicy meal, something mild or a dessert?')
 const prev=u.context
 const qty=p.qty??(p.swap?picked.quantity:offer?prev.qty:1)
 if(!Number.isInteger(qty)||qty<1||qty>50)return ask('How many servings would you like, from 1 to 50?')
 const cap=Math.min(c.budget,p.budget??Infinity,prev.cap??Infinity)
 const left=cap-c.total+(p.swap?picked.subtotal:0)
 const max_price=Math.floor(left/qty)
 if(max_price<1)return refuse('There’s no room in this budget. Please review the ₹'+cap+' limit.')
 const f={...p.filters,max_price,query:chosen||p.query,cuisine:p.cuisine}
 if(prev.diet==='jain'||!f.diet)f.diet=prev.diet??f.diet
 if(prev.diet==='veg'&&f.diet==='eggetarian')f.diet='veg'
 f.allergens=[...new Set([...(prev.allergens||[]),...f.allergens])]
 f.max_eta_minutes=p.filters.max_eta_minutes??prev.eta
 if(p.swap&&p.less){
 if(picked.spice_level===1)return refuse('That dish already has the lowest spice level, 1 out of 5.')
 f.max_spice=picked.spice_level-1
 }
 if(!p.swap&&c.items.some(d=>conflict(d,{diet:f.diet,allergens:f.allergens})||d.eta_minutes>(f.max_eta_minutes??Infinity)))return ask('An existing item conflicts with this request. Would you like to clear the cart?')
 const results=await call('search_restaurants',f)
 const options=results.restaurants.filter(r=>(!p.restaurant||clean(r.name).includes(clean(p.restaurant)))&&(!c.items.length||p.swap&&c.items.length===1||c.restaurant_id===r.id))
 const match=options[0]
 if(!match){
 const what=p.restaurant||p.query||p.cuisine||'dish'
 const blocked=[...new Set([...u.profile.allergens,...f.allergens])].join(', ').replaceAll('_',' ')
 const reason=blocked?' while avoiding '+blocked:''
 const large=qty>=5?' Any order over ₹2,000 needs a second confirmation.':''
 return refuse('I couldn’t find a matching '+what+' in '+u.profile.city+' for '+qty+' within ₹'+left+reason+' and your delivery and diet limits.'+large+' Would you like a different dish?')
 }
 const context={cap,allergens:f.allergens,diet:f.diet,eta:f.max_eta_minutes}
 if(p.browse&&!chosen&&!p.swap){
 const offers=options.slice(0,4).map(r=>({...r.best_match,restaurant:r.name}))
 u.context={...context,offers,qty}
 return reply('suggest','Here are '+offers.length+' matching options. Which one should I add?',{offers,qty})
 }
 const menu=await call('get_menu',{restaurant_id:match.id,...Object.fromEntries(Object.entries(f).filter(([k])=>k!=='sort'))})
 const d=menu.dishes.find(d=>d.id===match.best_match.id)
 if(!d)return refuse('I couldn’t verify this dish on the menu. Please try a different option.')
 await call('add_to_cart',{restaurant_id:match.id,dish_id:d.id,quantity:qty,replace_dish_id:p.swap?picked.id:undefined})
 u.context=context
 return review()
 })
 }catch(e){
 if(!(e instanceof Problem))throw e
 Object.assign(u,original);invalidate(u)
 return refuse(e.message)
 }
}
