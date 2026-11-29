export const galleryCategories=Object.freeze(['Robinhood Chain','Everyday tools','Data tools']);
export const gallery=Object.freeze([
 {id:'eth-budget',name:'ETH Budget Journey',category:'Robinhood Chain',kind:'budget',description:'Set an ETH budget, split it across planned runs, and keep a clear summary.',screens:3,features:['ETH inputs','Shared state','Budget summary']},
 {id:'workshop',name:'Workshop Cost Planner',category:'Everyday tools',kind:'workshop',description:'Bring venue, materials and people into one plan. See the total and cost per person.',screens:3,features:['Editable costs','Input validation','Cost breakdown']},
 {id:'task-board',name:'A Little Task Board',category:'Everyday tools',kind:'tasks',description:'Add your tasks, move them from To do to Done, and see how the work is going.',screens:3,features:['Three columns','Add & move tasks','Progress summary']},
 {id:'csv-expenses',name:'CSV Expense Explorer',category:'Data tools',kind:'csv',description:'Paste expense rows, check them, then filter a report and download your selection.',screens:3,features:['CSV validation','Category filters','CSV download']},
]);
export const galleryItem=id=>gallery.find(item=>item.id===id);
