// Marks a service use: the hook the kernel calls to bind the use to the feature that lists it.
export const useKey: unique symbol = Symbol('nixie.use');
