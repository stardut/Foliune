#import <AppKit/AppKit.h>
#import <objc/runtime.h>

typedef void (*FoliuneFullscreenChanged)(const void *context, bool fullscreen);
typedef void (*FoliuneFullscreenRelease)(void *context);

@interface FoliuneFullscreenObserver : NSObject
@property (nonatomic, assign) void *context;
@property (nonatomic, assign) FoliuneFullscreenChanged changed;
@property (nonatomic, assign) FoliuneFullscreenRelease releaseContext;
@property (nonatomic, assign) BOOL bookTitlebar;
@property (nonatomic, weak) NSView *bookContainer;
@end

// Keep the native button cluster and its hit area intact. The transparent
// overlay normally sits flush with the top left corner of the window.
static void positionBookTitlebar(NSWindow *window) {
    NSButton *close = [window standardWindowButton:NSWindowCloseButton];
    NSView *container = close.superview.superview;
    NSRect button = [close convertRect:close.bounds toView:container];
    NSPoint origin = NSMakePoint(28 - NSMidX(button), NSHeight(window.frame) - 38 - NSMidY(button));
    if (!NSEqualPoints(container.frame.origin, origin)) [container setFrameOrigin:origin];
}

@implementation FoliuneFullscreenObserver

- (void)titlebarFrameChanged:(NSNotification *)notification {
    // AppKit still lays out the buttons after changing their container.
    NSView *container = notification.object;
    dispatch_async(dispatch_get_main_queue(), ^{
        if (self.bookContainer == container) positionBookTitlebar(container.window);
    });
}

- (void)applyBookTitlebar:(BOOL)active toWindow:(NSWindow *)window {
    NSNotificationCenter *center = [NSNotificationCenter defaultCenter];
    [center removeObserver:self name:NSViewFrameDidChangeNotification object:self.bookContainer];
    self.bookContainer = nil;
    NSView *container = [window standardWindowButton:NSWindowCloseButton].superview.superview;
    if (!container) return;
    if (active) {
        self.bookContainer = container;
        // AppKit also resets the frame when screen sharing starts or ends, without resizing the window.
        [center addObserver:self selector:@selector(titlebarFrameChanged:) name:NSViewFrameDidChangeNotification object:container];
        positionBookTitlebar(window);
    } else {
        [container setFrameOrigin:NSMakePoint(0, NSHeight(window.frame) - NSHeight(container.frame))];
    }
}

- (void)willEnter:(NSNotification *)notification {
    if (self.bookTitlebar) [self applyBookTitlebar:NO toWindow:notification.object];
}

- (void)didEnter:(NSNotification *)notification {
    if (self.context) self.changed(self.context, true);
}

- (void)didExit:(NSNotification *)notification {
    // Let AppKit finish updating its responder chain before notifying WebKit.
    NSWindow *window = notification.object;
    dispatch_async(dispatch_get_main_queue(), ^{
        if (self.context && self.bookTitlebar) [self applyBookTitlebar:YES toWindow:window];
        if (self.context) self.changed(self.context, false);
    });
}

- (void)willClose:(NSNotification *)notification {
    self.bookContainer = nil;
    [[NSNotificationCenter defaultCenter] removeObserver:self];
    if (self.context) {
        void *context = self.context;
        self.context = NULL;
        self.releaseContext(context);
    }
}

- (void)dealloc {
    [self willClose:nil];
}

@end

static char observerKey;

void foliune_set_book_titlebar(void *windowPtr, bool active) {
    NSWindow *window = (__bridge NSWindow *)windowPtr;
    FoliuneFullscreenObserver *observer = objc_getAssociatedObject(window, &observerKey);
    observer.bookTitlebar = active;
    if (!(window.styleMask & NSWindowStyleMaskFullScreen)) [observer applyBookTitlebar:active toWindow:window];
}

void foliune_observe_fullscreen(void *windowPtr, void *context,
                                FoliuneFullscreenChanged changed,
                                FoliuneFullscreenRelease releaseContext) {
    NSWindow *window = (__bridge NSWindow *)windowPtr;
    FoliuneFullscreenObserver *observer = [FoliuneFullscreenObserver new];
    observer.context = context;
    observer.changed = changed;
    observer.releaseContext = releaseContext;
    objc_setAssociatedObject(window, &observerKey, observer, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
    NSNotificationCenter *center = [NSNotificationCenter defaultCenter];
    [center addObserver:observer selector:@selector(willEnter:) name:NSWindowWillEnterFullScreenNotification object:window];
    [center addObserver:observer selector:@selector(didEnter:) name:NSWindowDidEnterFullScreenNotification object:window];
    [center addObserver:observer selector:@selector(didExit:) name:NSWindowDidExitFullScreenNotification object:window];
    [center addObserver:observer selector:@selector(willClose:) name:NSWindowWillCloseNotification object:window];
}
