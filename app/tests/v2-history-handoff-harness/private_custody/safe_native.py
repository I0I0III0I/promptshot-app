"""Fresh overlay; historical W sources stay immutable."""
from native import Native as Baseline

class Native(Baseline):
    def close_transport(self):
        # A failed exit plus failed writer join must retain strong transport
        # custody, not close a HANDLE still used by synchronous WriteFile.
        if self.writer is not None and self.writer.is_alive():
            raise RuntimeError('active writer: retain original transport/pins; cleanup UNKNOWN')
        return Baseline.close_transport(self)
