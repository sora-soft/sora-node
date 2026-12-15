import fs from 'node:fs';
import path from 'node:path';

import {type ILoggerData, type ILoggerOutputOptions, Logger, LoggerOutput, Utility} from '@sora-soft/framework';
import {mkdirp} from 'mkdirp';
import moment from 'moment';

export interface IFileOutputOptions extends ILoggerOutputOptions {
  fileFormat: string;
}

class FileOutput extends LoggerOutput {
  constructor(options: IFileOutputOptions) {
    super(options);
    this.fileOptions_ = options;
    const filename = moment().format(this.fileOptions_.fileFormat);
    this.createFileStream(filename).catch(Utility.null);
    this.currentFileName_ = filename;
  }

  async output(data: ILoggerData) {
    const filename = moment().format(this.fileOptions_.fileFormat);
    if (filename !== this.currentFileName_ || !this.stream_) {
      await this.createFileStream(filename);
    }
    if (this.stream_) {
      // JSON Lines，一行一条：content 是结构化的日志内容，trace 和 error 只在有的时候出现
      const line = JSON.stringify({
        time: data.time.toISOString(),
        level: data.level,
        identify: data.identify,
        category: data.category,
        position: data.position,
        pid: data.pid,
        trace: data.trace,
        error: data.error ? Logger.errorMessage(data.error) : undefined,
        content: data.raw,
      });
      this.stream_.write(`${line}\n`);
    }
  }

  async createFileStream(filename: string) {
    if (this.creatingPromise_)
      return this.creatingPromise_;

    this.creatingPromise_ = new Promise(async (resolve) => {
      await mkdirp(path.dirname(filename));
      if (this.stream_)
        this.stream_.end();

      this.currentFileName_ = filename;
      this.stream_ = fs.createWriteStream(filename, {flags: 'a'});
      this.creatingPromise_ = null;
      resolve();
    });

    return this.creatingPromise_;
  }

  async end() {
    if (this.stream_) {
      this.stream_.end();
    }
  }

  private currentFileName_: string;
  private stream_?: fs.WriteStream;
  private fileOptions_: IFileOutputOptions;
  private creatingPromise_?: Promise<void> | null;
}

export {FileOutput};
