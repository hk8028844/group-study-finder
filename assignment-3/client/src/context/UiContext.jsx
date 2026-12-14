import { createContext, useContext } from "react";

// Lets any page open the log-in dialog ("Log in to join a group") without owning it.
export const UiContext = createContext({ requestLogin: () => {} });
export const useUi = () => useContext(UiContext);
