import { Request, Response, NextFunction } from 'express';
import * as RequestsService from './requests.service';

export const submitRequest = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await RequestsService.submitRequest({
      userId: req.user!.id,
      type: req.body.type,
      displayName: req.body.displayName,
      description: req.body.description,
      avatarUrl: req.body.avatarUrl,
      lore: req.body.lore,
      surveyAnswers: req.body.surveyAnswers,
    });
    res.status(201).json(result);
  } catch (err) { next(err); }
};

export const listRequests = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
    const result = await RequestsService.listRequests({
      page,
      limit,
      type: req.query.type as string | undefined,
      status: req.query.status as string | undefined,
      search: req.query.search as string | undefined,
      viewerRole: req.user?.role,
    });
    res.json(result);
  } catch (err) { next(err); }
};

export const getMyRequests = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await RequestsService.getMyRequests(req.user!.id);
    res.json(result);
  } catch (err) { next(err); }
};

export const approveRequest = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await RequestsService.approveRequest(String(req.params.id), req.user!.id);
    res.json(result);
  } catch (err) { next(err); }
};

export const rejectRequest = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await RequestsService.rejectRequest(
      String(req.params.id),
      req.user!.id,
      req.body.notes
    );
    res.json(result);
  } catch (err) { next(err); }
};
