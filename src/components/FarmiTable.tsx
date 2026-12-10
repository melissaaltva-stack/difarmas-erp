import {forwardRef,type ComponentPropsWithoutRef} from 'react';

/** Default native table for operational lists. Preserve semantic markup and module geometry.
 *  Use with the existing scroll region, ListPagination and ListExportActions.
 *  Document editors, receipt previews and printed documents have their own layout.
 */
export const FarmiTable=forwardRef<HTMLTableElement,ComponentPropsWithoutRef<'table'>>(function FarmiTable({className='',...props},ref){
 return <table {...props} ref={ref} className={['farmi-table','farmi-table--list',className].filter(Boolean).join(' ')} data-farmi-list="true"/>;
});
