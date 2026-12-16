import {expect,it,vi} from 'vitest';
import {createOpeningTrace} from './openingTrace';
it('correlates one immutable opening and ignores stale document callbacks',()=>{
 const clock=vi.fn().mockReturnValueOnce(1).mockReturnValueOnce(2).mockReturnValueOnce(3);
 const t=createOpeningTrace('editor-1:7',7,clock)!;
 t.mark('assignment_received');t.mark('initial_layout_commit');
 t.mark('initial_layout_commit'); // first commit only
 expect(t.snapshot(8)).toBeUndefined();
 expect(t.snapshot(7)).toEqual({correlation_id:'editor-1:7',capture_id:7,marks_ms:{assignment_received:1,initial_layout_commit:2}});
 expect(t.isCurrent(8)).toBe(false);expect(t.isCurrent(7)).toBe(true);
 t.dispose();t.mark('decode_resolved');expect(t.snapshot(7)).toBeUndefined();expect(clock).toHaveBeenCalledTimes(2);
});
it('does no clock work without the native diagnostic guard',()=>{
 const clock=vi.fn(()=>{throw Error('unguarded timing');});
 expect(createOpeningTrace(undefined,7,clock)).toBeUndefined();expect(clock).not.toHaveBeenCalled();
});
