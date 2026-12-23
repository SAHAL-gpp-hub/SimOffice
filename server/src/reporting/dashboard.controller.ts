import {
  Controller,
  Get,
  Post,
  Param,
  Body,
  UseGuards,
  Req,
  UsePipes,
  HttpCode,
} from '@nestjs/common';
import { DashboardService } from './dashboard.service';
import { TeacherGuard } from '../auth/teacher/teacher.guard';
import { z } from 'zod';
import { ZodValidationPipe } from '../zod-validation.pipe';

const hintSchema = z.object({
  message: z.string().min(1),
});
type HintDto = z.infer<typeof hintSchema>;

const switchProblemSchema = z.object({
  problemKey: z.string().min(1),
});
type SwitchProblemDto = z.infer<typeof switchProblemSchema>;

const createTeacherSessionSchema = z.object({
  problemKey: z.string().min(1),
  classId: z.string().uuid().optional(),
  timeLimitMinutes: z.number().int().min(5).max(240).optional(),
});
type CreateTeacherSessionDto = z.infer<typeof createTeacherSessionSchema>;

@Controller('sessions')
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get(':id/dashboard')
  @UseGuards(TeacherGuard)
  async getDashboard(@Req() req, @Param('id') id: string) {
    return this.dashboardService.getSessionDashboard(id, req.user.id);
  }

  @Post(':id/problem')
  @UseGuards(TeacherGuard)
  @UsePipes(new ZodValidationPipe(switchProblemSchema))
  async switchProblem(
    @Req() req,
    @Param('id') id: string,
    @Body() body: SwitchProblemDto,
  ) {
    return this.dashboardService.switchSessionProblem(id, req.user.id, body.problemKey);
  }

  @Post(':id/teams/:teamId/hint')
  @HttpCode(204)
  @UseGuards(TeacherGuard)
  @UsePipes(new ZodValidationPipe(hintSchema))
  async sendHint(
    @Req() req,
    @Param('id') id: string,
    @Param('teamId') teamId: string,
    @Body() body: HintDto,
  ) {
    await this.dashboardService.sendHint(id, teamId, req.user.id, body.message);
  }
}

@Controller('teacher')
export class TeacherController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get('problems')
  @UseGuards(TeacherGuard)
  listProblems() {
    return this.dashboardService.listProblems();
  }

  @Get('sessions')
  @UseGuards(TeacherGuard)
  async listSessions(@Req() req) {
    return this.dashboardService.listTeacherSessions(req.user.id);
  }

  @Post('sessions')
  @UseGuards(TeacherGuard)
  @UsePipes(new ZodValidationPipe(createTeacherSessionSchema))
  async createSession(@Req() req, @Body() body: CreateTeacherSessionDto) {
    return this.dashboardService.createTeacherSession(req.user.id, body);
  }
}
