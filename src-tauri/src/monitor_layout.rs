// Monitor topology only: independent of Win32 and WebView state.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct Screen {
    pub id: String,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub scale_milli: u32,
    pub primary: bool,
}

fn normalized(mut screens: Vec<Screen>) -> Vec<Screen> { screens.sort(); screens }

pub struct TopologyTracker {
    applied: Vec<Screen>,
    pending: Option<Vec<Screen>>,
}
impl TopologyTracker {
    pub fn new(screens: Vec<Screen>) -> Self { Self { applied: normalized(screens), pending: None } }
    // Require two matching observations. An empty enumeration is a transient failure,
    // not permission to destroy every visible island and dock.
    pub fn observe(&mut self, screens: Vec<Screen>) -> bool {
        if screens.is_empty() { self.pending = None; return false; }
        let screens = normalized(screens);
        if screens == self.applied { self.pending = None; return false; }
        if self.pending.as_ref() == Some(&screens) {
            self.applied = screens;
            self.pending = None;
            return true;
        }
        self.pending = Some(screens);
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn screens() -> Vec<Screen> {
        vec![
            Screen { id: "primary".into(), x:0,y:0,width:1920,height:1080,scale_milli:1000,primary:true },
            Screen { id: "portrait".into(), x:1920,y:-232,width:1080,height:1920,scale_milli:1250,primary:false },
            Screen { id: "left".into(), x:-1920,y:-499,width:1920,height:1080,scale_milli:1000,primary:false },
        ]
    }
    #[test] fn enumeration_order_is_not_a_layout_change() {
        let mut tracker = TopologyTracker::new(screens());
        let mut reordered = screens(); reordered.reverse();
        assert!(!tracker.observe(reordered.clone())); assert!(!tracker.observe(reordered));
    }
    #[test] fn reconnect_waits_for_a_stable_three_screen_layout() {
        let mut two = screens(); two.pop();
        let mut tracker = TopologyTracker::new(two.clone());
        assert!(!tracker.observe(screens()));
        assert!(!tracker.observe(two));
        assert!(!tracker.observe(screens())); assert!(tracker.observe(screens()));
        assert!(!tracker.observe(screens()));
    }
    #[test] fn scale_primary_and_negative_position_changes_are_detected() {
        for change in 0..3 {
            let mut tracker = TopologyTracker::new(screens()); let mut updated = screens();
            match change { 0 => updated[1].scale_milli=1500, 1 => { updated[0].primary=false; updated[1].primary=true; }, _ => updated[2].y=-600 }
            assert!(!tracker.observe(updated.clone())); assert!(tracker.observe(updated));
        }
    }
    #[test] fn an_empty_query_does_not_remove_all_windows() {
        let mut tracker = TopologyTracker::new(screens());
        assert!(!tracker.observe(vec![])); assert!(!tracker.observe(screens()));
    }
}
