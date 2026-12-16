"""Private plan extension: durable single-use issue burn before payload work."""
from plan_baseline import NativeHistoryPlan as Baseline, require
from sender_broker import publish_file
class NativeHistoryPlan(Baseline):
    def issue(self,g,recipient_pid):
        require(g in ('A','B') and g not in self.used,'issue already burned')
        self.used.add(g)
        publish_file(self.run/g/'issue-burn.json',{'generation':g,'recipient_pid':recipient_pid,'native_authorized':False})
        return super().issue(g,recipient_pid)
