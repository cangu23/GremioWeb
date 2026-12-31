import { Request, Response, NextFunction } from 'express';
import * as CommissionsService from './commissions.service';

export const listArtists = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await CommissionsService.listArtists({
      search: req.query.search ? String(req.query.search) : undefined,
      category: req.query.category ? String(req.query.category) : undefined,
      status: req.query.status ? String(req.query.status) : undefined,
      page: req.query.page ? Number(req.query.page) : 1,
      limit: req.query.limit ? Number(req.query.limit) : 12,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
};

export const getPublicWipBoard = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = await CommissionsService.getPublicWipBoard({
      category: req.query.category ? String(req.query.category) : undefined,
      limit: req.query.limit ? Number(req.query.limit) : 24,
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
};

export const getArtistPublicProfile = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = await CommissionsService.getArtistPublicProfile(String(req.params.id));
    res.json(data);
  } catch (err) {
    next(err);
  }
};

export const getMyArtistProfile = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = await CommissionsService.getMyArtistProfile(req.user!.id);
    res.json(data);
  } catch (err) {
    next(err);
  }
};

export const upsertMyArtistProfile = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = await CommissionsService.upsertMyArtistProfile(req.user!.id, req.body);
    res.json(data);
  } catch (err) {
    next(err);
  }
};

export const createService = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const service = await CommissionsService.createService(req.user!.id, req.body);
    res.status(201).json(service);
  } catch (err) {
    next(err);
  }
};

export const updateService = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const service = await CommissionsService.updateService(req.user!.id, String(req.params.serviceId), req.body);
    res.json(service);
  } catch (err) {
    next(err);
  }
};

export const deleteService = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await CommissionsService.deleteService(req.user!.id, String(req.params.serviceId));
    res.json(result);
  } catch (err) {
    next(err);
  }
};

export const createOrder = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const order = await CommissionsService.createOrder(req.user!.id, req.body);
    res.status(201).json(order);
  } catch (err) {
    next(err);
  }
};

export const getMyOrders = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const rawScope = String(req.query.scope || 'all');
    const scope = rawScope === 'client' || rawScope === 'artist' ? rawScope : 'all';
    const orders = await CommissionsService.getMyOrders(req.user!.id, scope);
    res.json(orders);
  } catch (err) {
    next(err);
  }
};

export const updateOrderStatus = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const order = await CommissionsService.updateOrderStatus(req.user!.id, String(req.params.orderId), req.body);
    res.json(order);
  } catch (err) {
    next(err);
  }
};

export const addWipUpdate = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const order = await CommissionsService.addWipUpdate(req.user!.id, String(req.params.orderId), req.body);
    res.status(201).json(order);
  } catch (err) {
    next(err);
  }
};

export const approveWipUpdate = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const order = await CommissionsService.approveWipUpdate(
      req.user!.id,
      String(req.params.orderId),
      String(req.params.wipId)
    );
    res.json(order);
  } catch (err) {
    next(err);
  }
};

export const createReview = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const review = await CommissionsService.createReview(req.user!.id, String(req.params.orderId), req.body);
    res.status(201).json(review);
  } catch (err) {
    next(err);
  }
};

export const adminUpdateArtist = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const artist = await CommissionsService.adminUpdateArtist(String(req.params.artistId), req.body);
    res.json(artist);
  } catch (err) {
    next(err);
  }
};
