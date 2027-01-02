// Search results are purchase actions even for users with product-edit permission.
// Recent products keep their existing double-click edit gesture.
export function catalogClickAction(searchActive:boolean,canEdit:boolean,detail:number):'add'|'schedule'|'ignore'{
 if(searchActive||!canEdit||detail===0)return 'add';
 return detail>1?'ignore':'schedule';
}

// A retained query is the already-selected item, not a new barcode input.
export function catalogSearchEnterAction(retained:boolean,shortcutsEnabled:boolean,blockingSurface:boolean):'checkout'|'scan'|'none'{
 if(!retained)return 'scan';
 return shortcutsEnabled&&!blockingSurface?'checkout':'none';
}
