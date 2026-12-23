import { Module } from '@nestjs/common';
import { DashboardController, TeacherController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';
import { DebriefController } from './debrief.controller';
import { DebriefService } from './debrief.service';
import { DbModule } from '../db/db.module';

@Module({
  imports: [DbModule],
  controllers: [DashboardController, TeacherController, DebriefController],
  providers: [DashboardService, DebriefService],
})
export class ReportingModule {}
