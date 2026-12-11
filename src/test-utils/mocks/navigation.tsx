/**
 * Jest mocks for the interface-only Vega libraries.
 *
 * Since Vega SDK 2.0 the npm tarballs of the RN 0.83 libraries
 * (react-native-gesture-handler, react-native-safe-area-context,
 * react-navigation__*, react-native-screens) contain type declarations only.
 * The JavaScript is provided by the system bundle on the device, so Jest cannot
 * load it from node_modules. Tests mock these libraries instead.
 *
 * Each export below is wired up in jest.setup.tsx.
 */
import type { ReactElement, ReactNode } from 'react';
import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Text, View } from 'react-native';

// ---------------------------------------------------------------------------
// react-native-gesture-handler
// ---------------------------------------------------------------------------

export const gestureHandler = {
  GestureHandlerRootView: View,
  gestureHandlerRootHOC: <T,>(Component: T) => Component,
};

// ---------------------------------------------------------------------------
// react-native-safe-area-context
// ---------------------------------------------------------------------------

const insets = { top: 0, right: 0, bottom: 0, left: 0 };
const frame = { x: 0, y: 0, width: 1920, height: 1080 };

export const safeAreaContext = {
  SafeAreaProvider: ({ children }: { children?: ReactNode }) => <>{children}</>,
  SafeAreaConsumer: ({
    children,
  }: {
    children: (value: typeof insets) => ReactNode;
  }) => <>{children(insets)}</>,
  SafeAreaView: View,
  useSafeAreaInsets: () => insets,
  useSafeAreaFrame: () => frame,
  initialWindowMetrics: { insets, frame },
};

// ---------------------------------------------------------------------------
// react-native-screens
// ---------------------------------------------------------------------------

export const screens = {
  enableScreens: jest.fn(),
  enableFreeze: jest.fn(),
  screensEnabled: jest.fn(() => false),
  Screen: View,
  ScreenContainer: View,
};

// ---------------------------------------------------------------------------
// react-navigation__core / native / stack / drawer
// ---------------------------------------------------------------------------

type Route = { key: string; name: string; params?: unknown };

type NavigationMock = {
  navigate: jest.Mock;
  goBack: jest.Mock;
  push: jest.Mock;
  pop: jest.Mock;
  popToTop: jest.Mock;
  replace: jest.Mock;
  reset: jest.Mock;
  setOptions: jest.Mock;
  setParams: jest.Mock;
  dispatch: jest.Mock;
  canGoBack: jest.Mock;
  isFocused: jest.Mock;
  getParent: jest.Mock;
  getState: jest.Mock;
  addListener: jest.Mock;
};

const createNavigationMock = (): NavigationMock => {
  const navigation: NavigationMock = {
    navigate: jest.fn(),
    goBack: jest.fn(),
    push: jest.fn(),
    pop: jest.fn(),
    popToTop: jest.fn(),
    replace: jest.fn(),
    reset: jest.fn(),
    setOptions: jest.fn(),
    setParams: jest.fn(),
    dispatch: jest.fn(),
    canGoBack: jest.fn(() => false),
    isFocused: jest.fn(() => true),
    getParent: jest.fn(),
    getState: jest.fn(() => ({ routes: [], index: 0 })),
    addListener: jest.fn(() => jest.fn()),
  };
  navigation.getParent.mockReturnValue(navigation);
  return navigation;
};

const NavigationContext = createContext<NavigationMock | undefined>(undefined);
const RouteContext = createContext<Route | undefined>(undefined);

const NavigationContainer = ({ children }: { children?: ReactNode }) => {
  const navigation = useMemo(() => createNavigationMock(), []);
  return (
    <NavigationContext.Provider value={navigation}>
      {children}
    </NavigationContext.Provider>
  );
};

type ScreenRenderProps = { navigation: NavigationMock; route: Route };

type NavigateArgs = [string, unknown?] | [{ name: string; params?: unknown }];

type ScreenProps = {
  name: string;
  component?: React.ComponentType<ScreenRenderProps>;
  children?: (props: ScreenRenderProps) => ReactNode;
  initialParams?: unknown;
  options?: ScreenOptions | ((args: ScreenRenderProps) => ScreenOptions);
};

type ScreenOptions = { headerShown?: boolean; title?: string };

/** Marker component. Navigators below read its props and never render it. */
const Screen = (_: ScreenProps) => null;
const Group = ({ children }: { children?: ReactNode }) => <>{children}</>;

let routeKeyCounter = 0;
const makeRoute = (name: string, params?: unknown): Route => {
  routeKeyCounter += 1;
  return { key: `${name}-${routeKeyCounter}`, name, params };
};

const collectScreens = (children: ReactNode): ReactElement<ScreenProps>[] => {
  const result: ReactElement<ScreenProps>[] = [];
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) {
      return;
    }
    if (child.type === React.Fragment || child.type === Group) {
      result.push(
        ...collectScreens((child.props as { children?: ReactNode }).children),
      );
    } else if (child.type === Screen) {
      result.push(child as ReactElement<ScreenProps>);
    }
  });
  return result;
};

/**
 * Minimal stateful stack. It renders the top screen of the stack and supports
 * the navigation actions the app uses. Unknown route names are forwarded to
 * the parent navigator, like the real library does.
 */
const Navigator = ({
  children,
  initialRouteName,
  screenOptions,
}: {
  children?: ReactNode;
  initialRouteName?: string;
  screenOptions?: ScreenProps['options'];
}) => {
  const parent = useContext(NavigationContext);
  const screenElements = collectScreens(children);
  const screensRef = useRef(screenElements);
  screensRef.current = screenElements;

  const first = screenElements.find((s) => s.props.name === initialRouteName)
    ? initialRouteName
    : screenElements[0]?.props.name;

  const stackRef = useRef<Route[]>([]);
  const [stack, setStack] = useState<Route[]>(() =>
    first
      ? [
          makeRoute(
            first,
            screenElements.find((s) => s.props.name === first)?.props
              .initialParams,
          ),
        ]
      : [],
  );
  stackRef.current = stack;

  const navigation = useMemo(() => {
    const nav = createNavigationMock();
    const has = (name: string) =>
      screensRef.current.some((s) => s.props.name === name);
    const initialParamsOf = (name: string) =>
      screensRef.current.find((s) => s.props.name === name)?.props
        .initialParams;
    const toTarget = (args: NavigateArgs) =>
      typeof args[0] === 'string'
        ? { name: args[0], params: args[1] }
        : { name: args[0].name, params: args[0].params };

    nav.navigate.mockImplementation((...args: NavigateArgs) => {
      const { name, params } = toTarget(args);
      if (!has(name)) {
        return parent?.navigate(...args);
      }
      setStack((prev) => {
        const index = prev.findIndex((r) => r.name === name);
        const route = makeRoute(name, params ?? initialParamsOf(name));
        return index >= 0 ? [...prev.slice(0, index), route] : [...prev, route];
      });
    });
    nav.push.mockImplementation((...args: NavigateArgs) => {
      const { name, params } = toTarget(args);
      setStack((prev) => [...prev, makeRoute(name, params)]);
    });
    nav.replace.mockImplementation((...args: NavigateArgs) => {
      const { name, params } = toTarget(args);
      setStack((prev) => [...prev.slice(0, -1), makeRoute(name, params)]);
    });
    nav.goBack.mockImplementation(() => {
      setStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
    });
    nav.pop.mockImplementation(nav.goBack);
    nav.popToTop.mockImplementation(() => {
      setStack((prev) => prev.slice(0, 1));
    });
    nav.reset.mockImplementation(
      (state: { routes: { name: string; params?: unknown }[] }) => {
        const routes = state.routes
          .filter((r) => has(r.name))
          .map((r) => makeRoute(r.name, r.params));
        if (routes.length > 0) {
          setStack(routes);
        }
      },
    );
    nav.setParams.mockImplementation((params: object) => {
      setStack((prev) => {
        const top = prev[prev.length - 1];
        return top
          ? [
              ...prev.slice(0, -1),
              { ...top, params: { ...(top.params as object), ...params } },
            ]
          : prev;
      });
    });
    nav.canGoBack.mockImplementation(() => stackRef.current.length > 1);
    nav.getParent.mockImplementation(() => parent ?? nav);
    return nav;
  }, [parent]);

  const route = stack[stack.length - 1];
  const active = route
    ? screenElements.find((s) => s.props.name === route.name)
    : undefined;

  if (!route || !active) {
    return null;
  }

  const { component: Component, children: render } = active.props;
  const resolveOptions = (options: ScreenProps['options']): ScreenOptions =>
    typeof options === 'function'
      ? options({ route, navigation })
      : (options ?? {});
  const options = {
    ...resolveOptions(screenOptions),
    ...resolveOptions(active.props.options),
  };

  return (
    <NavigationContext.Provider value={navigation}>
      <RouteContext.Provider key={route.key} value={route}>
        {/* The real stack shows a header titled with the route name by default. */}
        {options.headerShown === false ? null : (
          <Text>{options.title ?? route.name}</Text>
        )}
        {Component ? (
          <Component navigation={navigation} route={route} />
        ) : (
          render?.({ navigation, route })
        )}
      </RouteContext.Provider>
    </NavigationContext.Provider>
  );
};

const createNavigator = () => ({ Navigator, Screen, Group });

export const navigationCore = {
  NavigationContainer,
  NavigationContext,
  useNavigation: () => useContext(NavigationContext) ?? createNavigationMock(),
  useRoute: () => useContext(RouteContext) ?? { key: 'mock', name: 'mock' },
  useIsFocused: () => true,
  useFocusEffect: (effect: () => void | (() => void)) => {
    const effectRef = useRef(effect);
    useEffect(() => effectRef.current(), []);
  },
  getFocusedRouteNameFromRoute: (route: { name?: string }) => route.name,
  useTheme: () => ({ colors: {} }),
  DefaultTheme: { dark: false, colors: {} },
  CommonActions: {},
  StackActions: {},
};

export const navigationNative = {
  ...navigationCore,
};

export const navigationStack = {
  createStackNavigator: createNavigator,
  CardStyleInterpolators: {},
  TransitionPresets: {},
};

export const navigationDrawer = {
  createDrawerNavigator: createNavigator,
  useDrawerStatus: () => 'closed',
  DrawerContentScrollView: View,
};

export const navigationElements = {
  Header: View,
  HeaderBackButton: View,
  useHeaderHeight: () => 0,
};
